import { editDistance, normalize, stem, tokenize } from "./text"
import type { ParsedQuery, QueryTerm } from "./query"

export type SearchField = "title" | "tags" | "category" | "ingredients" | "description"

export interface SearchDocument {
  slug: string
  fields: Partial<Record<SearchField, string[]>>
}

export interface LexicalHit {
  slug: string
  score: number
  /** Number of query terms this document matched. */
  matched: number
  /** Every query term matched exactly (not only through a prefix or a typo). */
  exact: boolean
  /** The query is one of the recipe titles, word for word. */
  title: boolean
}

export interface LexicalResult {
  hits: LexicalHit[]
  /** Number of meaningful terms in the query (0 means "no filtering"). */
  termCount: number
  /** Recipes removed by a negation ("sans porc"). */
  excluded: Set<string>
  /** Recipes matching at least one required term: where the semantic layer may add results. */
  related: Set<string>
}

const FIELD_WEIGHTS: Record<SearchField, number> = {
  title: 3,
  tags: 2,
  category: 2,
  ingredients: 1.5,
  description: 1,
}

const PREFIX_FACTOR = 0.75
const FUZZY_FACTOR = [1, 0.6, 0.4]

/** Where a term appears. The three lists are parallel, in increasing docIndex order. */
interface Posting {
  docs: number[]
  /** Accumulated field weights. */
  weights: number[]
  /** The term is outside the description. */
  strong: boolean[]
  hasStrong: boolean
  /** The last field added to this term, see fieldCount. */
  lastField: number
}

interface Match {
  termIndex: number
  factor: number
}

const compoundTags = new Map<string, string>()

/**
 * Compound tags are also indexed as one word, so "sans sucre" means the sans-sucre tag and not
 * "any sans-xxx tag + sugar in the ingredients".
 */
function compoundTag(tag: string): string {
  let compound = compoundTags.get(tag)
  if (compound === undefined) {
    compound = stem(normalize(tag).replace(/ /g, ""))
    compoundTags.set(tag, compound)
  }
  return compound
}

export class LexicalIndex {
  private slugs: string[] = []
  private titleWords = new Set<string>()
  private terms: string[] = []
  private termIds = new Map<string, number>()
  /** termId -> the documents having the term */
  private postings: Posting[] = []
  /** Numbers each field of each document, to add a repeated word only once. */
  private fieldCount = 0
  /** docIndex -> the words of each title (one set per language) */
  private titles: Set<string>[][] = []

  /** stem -> stems meaning the same thing in another language (see buildTagAliases) */
  private aliases: Map<string, string[]>

  constructor(documents: SearchDocument[], aliases: Map<string, string[]> = new Map()) {
    this.aliases = aliases
    documents.forEach((doc) => this.add(doc))
  }

  add(doc: SearchDocument) {
    const docIndex = this.slugs.length
    this.slugs.push(doc.slug)
    const titles = doc.fields.title ?? []
    for (const title of titles) {
      for (const word of normalize(title).split(" ")) this.titleWords.add(word)
    }
    this.titles.push(titles.map((title) => new Set(tokenize(title))))
    for (const field of Object.keys(FIELD_WEIGHTS) as SearchField[]) {
      this.fieldCount++
      for (const text of doc.fields[field] ?? []) {
        for (const token of tokenize(text)) this.addToken(token, docIndex, field)
        if (field === "tags") this.addToken(compoundTag(text), docIndex, field)
      }
    }
  }

  private addToken(token: string, docIndex: number, field: SearchField) {
    let id = this.termIds.get(token)
    if (id === undefined) {
      id = this.terms.length
      this.terms.push(token)
      this.termIds.set(token, id)
      this.postings.push({ docs: [], weights: [], strong: [], hasStrong: false, lastField: 0 })
    }
    const posting = this.postings[id]
    // A field counts once, however many times it repeats the word.
    if (posting.lastField === this.fieldCount) return
    posting.lastField = this.fieldCount
    let last = posting.docs.length - 1
    if (posting.docs[last] !== docIndex) {
      last = posting.docs.push(docIndex) - 1
      posting.weights.push(0)
      posting.strong.push(false)
    }
    posting.weights[last] += FIELD_WEIGHTS[field]
    if (field !== "description") posting.strong[last] = posting.hasStrong = true
  }

  search(query: ParsedQuery): LexicalResult {
    const excluded = new Set<string>()
    for (const term of query.exclude) {
      for (const candidate of term.stems) {
        const id = this.termIds.get(candidate)
        if (id === undefined) continue
        const { docs, strong } = this.postings[id]
        docs.forEach((docIndex, i) => strong[i] && excluded.add(this.slugs[docIndex]))
      }
    }
    if (query.terms.length === 0) return { hits: [], termCount: 0, excluded, related: new Set() }

    const docScores = new Map<number, { score: number; matched: number; exact: number }>()
    const n = this.slugs.length
    let requiredCount = 0

    for (const term of query.terms) {
      const { matches, confident } = this.matchQueryTerm(term)
      // Only words that characterise a recipe (title, tags, category, ingredients) are required. A word only
      // reached through a typo, or only found in descriptions ("dinner", "soirée"), just boosts the ranking:
      // it must not restrict "quick vegetarian dinner" to the one recipe whose description says "dinner".
      const characteristic = matches.some((m) => this.postings[m.termIndex].hasStrong)
      const required = query.terms.length === 1 || (confident && characteristic)
      if (required && matches.length > 0) requiredCount++
      const scores = new Float64Array(n)
      const exacts = new Uint8Array(n)
      const strongs = new Uint8Array(n)
      for (const { termIndex, factor } of matches) {
        const { docs, weights, strong } = this.postings[termIndex]
        const idf = Math.log(1 + n / docs.length)
        for (let i = 0; i < docs.length; i++) {
          const docIndex = docs[i]
          const score = factor * idf * weights[i]
          if (score > scores[docIndex]) scores[docIndex] = score
          if (factor === 1) exacts[docIndex] = 1
          if (strong[i]) strongs[docIndex] = 1
        }
      }
      for (let docIndex = 0; docIndex < n; docIndex++) {
        // A matching document always has a positive score.
        if (scores[docIndex] === 0) continue
        const entry = docScores.get(docIndex) ?? { score: 0, matched: 0, exact: 0 }
        entry.score += scores[docIndex]
        // "dessert" is satisfied by a dessert, not by a main course whose description suggests one.
        if (required && (strongs[docIndex] || !characteristic)) entry.matched += 1
        if (exacts[docIndex]) entry.exact += 1
        docScores.set(docIndex, entry)
      }
    }

    // AND semantics over the required terms that exist in the corpus: "poulet curry" only keeps recipes with
    // both, while a word that matches nothing at all ("recette végétarienne") does not empty the result list.
    const hits: LexicalHit[] = []
    const related = new Set<string>()
    const queryWords = new Set(query.terms.map((term) => term.stems[0]))
    const isTitle = (docIndex: number) =>
      this.titles[docIndex].some((words) => words.size === queryWords.size && [...queryWords].every((w) => words.has(w)))
    for (const [docIndex, { score, matched, exact }] of docScores) {
      const slug = this.slugs[docIndex]
      if (matched > 0 && !excluded.has(slug)) related.add(slug)
      if (matched < requiredCount || excluded.has(slug)) continue
      hits.push({ slug, score, matched, exact: exact === query.terms.length, title: isTitle(docIndex) })
    }
    // Typing a recipe's full title must find that recipe first, even when others use the same words more.
    hits.sort(
      (a, b) =>
        Number(b.title) - Number(a.title) ||
        Number(b.exact) - Number(a.exact) ||
        b.score - a.score ||
        // Slugs are plain ASCII: localeCompare gives the same order, but its first use is slow on a phone.
        (a.slug < b.slug ? -1 : 1)
    )
    return { hits, termCount: query.terms.length, excluded, related }
  }

  private matchQueryTerm(term: QueryTerm): { matches: Match[]; confident: boolean } {
    if (term.typed) {
      const typed = this.matchTyped(term.typed)
      if (typed) return { matches: typed, confident: true }
    }
    const matches = this.matchTerm(term.stems, term.typed !== undefined)
    const prefixIsConfident = term.typed !== undefined || term.stems[0].length >= 4
    const confident = matches.some((m) => m.factor === 1 || (m.factor === PREFIX_FACTOR && prefixIsConfident))
    return { matches, confident }
  }

  private matchTyped(word: string): Match[] | null {
    if (word === stem(word) || this.titleWords.has(word)) return null
    const matches: Match[] = []
    this.terms.forEach((term, termIndex) => {
      if (term.startsWith(word)) matches.push({ termIndex, factor: term === word ? 1 : PREFIX_FACTOR })
    })
    return matches.length > 0 ? matches : null
  }

  private matchTerm(stems: string[], isTyping: boolean): Match[] {
    const slot = stems[0]
    const candidates = [...new Set(stems.flatMap((s) => [s, ...(this.aliases.get(s) ?? [])]))]
    const exact = candidates.flatMap((candidate) => this.termIds.get(candidate) ?? [])
    const matches: Match[] = exact.map((termIndex) => ({ termIndex, factor: 1 }))

    // A word that exists as such is not expanded by prefix ("pasta" should not match "pastèque"),
    // and only long words still tolerate a typo.
    const hasExact = exact.length > 0
    const allowPrefix = !hasExact && (isTyping || slot.length >= 3)
    const maxTypos = hasExact ? (slot.length >= 7 ? 1 : 0) : slot.length >= 8 ? 2 : slot.length >= 5 ? 1 : 0
    this.terms.forEach((term, termIndex) => {
      if (exact.includes(termIndex)) return
      if (allowPrefix && term.startsWith(slot)) {
        matches.push({ termIndex, factor: PREFIX_FACTOR })
      } else if (maxTypos > 0) {
        const distance = editDistance(slot, term, maxTypos)
        if (distance <= maxTypos) matches.push({ termIndex, factor: FUZZY_FACTOR[distance] })
      }
    })
    return matches
  }
}
