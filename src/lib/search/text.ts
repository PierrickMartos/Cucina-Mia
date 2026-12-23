// Text normalisation shared by the lexical index and queries (French, English and Italian).

const STOPWORDS = new Set([
  // fr
  "le", "la", "les", "l", "de", "des", "du", "d", "un", "une", "et", "ou", "a", "au", "aux", "en", "avec",
  "pour", "par", "sur", "dans", "ce", "ces", "cette", "mon", "ma", "mes", "qui", "que", "est", "se", "sa", "son",
  "recette", "recettes", "facon",
  // en
  "the", "of", "and", "or", "an", "with", "for", "in", "on", "to", "my", "recipe", "recipes", "style",
  // it
  "il", "lo", "gli", "i", "di", "del", "della", "dei", "delle", "e", "con", "per", "da", "al", "alla", "allo",
  "ai", "alle", "ricetta", "ricette",
  // units
  "g", "kg", "mg", "ml", "cl", "dl", "l", "cs", "cc", "cuil", "cuillere", "cuilleres", "tbsp", "tsp", "cup",
  "cups", "qs", "q", "s", "pincee", "pinch",
])

function fold(text: string): string {
  return text
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}

interface Chunk {
  normalized: string
  tokens: string[]
}

// Recipes repeat the same words thousands of times: each piece of text between two spaces is analysed once.
const chunks = new Map<string, Chunk>()

function analyse(raw: string): Chunk {
  let chunk = chunks.get(raw)
  if (!chunk) {
    const normalized = fold(raw)
    const tokens = normalized
      .split(" ")
      .filter((w) => w.length > 0 && !STOPWORDS.has(w) && !/^\d+$/.test(w))
      .map(stem)
    chunk = { normalized, tokens }
    chunks.set(raw, chunk)
  }
  return chunk
}

export function normalize(text: string): string {
  let result = ""
  for (const raw of text.split(" ")) {
    const { normalized } = analyse(raw)
    if (normalized) result += result ? " " + normalized : normalized
  }
  return result
}

/**
 * Deliberately light, language-agnostic stemmer: folds plurals and the final vowel so that
 * "tomates" / "tomate" / "tomatoes" / "tomato" and "pomodori" / "pomodoro" share a stem.
 */
export function stem(word: string): string {
  let w = word
  if (w.length > 3 && (w.endsWith("s") || w.endsWith("x"))) w = w.slice(0, -1)
  // French feminine "-aise" / "-oise" -> same stem as "-ais" / "-ois" (japonaise / japonais, liégeoise / liégeois).
  if (w.length > 6 && /[ao]ise$/.test(w)) w = w.slice(0, -2)
  for (let i = 0; i < 2 && w.length > 4 && /[aeio]$/.test(w); i++) w = w.slice(0, -1)
  // French feminine forms: "italienne" -> "italien", "crémeuse" -> "crémeux".
  if (w.length > 5 && w.endsWith("nn")) w = w.slice(0, -1)
  if (w.length > 5 && w.endsWith("eus")) w = w.slice(0, -1)
  return w
}

// The same tags are on many recipes, and the index is built again when the ingredients arrive.
const tokensByText = new Map<string, readonly string[]>()

/** Normalised, stemmed tokens without stopwords or bare numbers. */
export function tokenize(text: string): readonly string[] {
  let tokens = tokensByText.get(text)
  if (!tokens) {
    tokens = text.split(" ").flatMap((raw) => analyse(raw).tokens)
    tokensByText.set(text, tokens)
  }
  return tokens
}

/** Damerau-Levenshtein (optimal string alignment) distance, or `max + 1` when it is above `max`. */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1
  // A shared start or end never changes the distance.
  let start = 0
  let endA = a.length
  let endB = b.length
  while (start < endA && start < endB && a[start] === b[start]) start++
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--
    endB--
  }
  const height = endA - start
  const width = endB - start
  if (height === 0 || width === 0) return height + width
  if (max === 1) {
    // Both ends differ here, so one edit is either one other letter or two swapped letters.
    if (height === 1 && width === 1) return 1
    const swapped = height === 2 && width === 2 && a[start] === b[start + 1] && a[start + 1] === b[start]
    return swapped ? 1 : 2
  }
  let prevPrev: number[] = []
  let prev: number[] = []
  for (let j = 0; j <= width; j++) prev.push(j)
  for (let i = 1; i <= height; i++) {
    const charA = a.charCodeAt(start + i - 1)
    const curr = [i]
    let rowMin = i
    for (let j = 1; j <= width; j++) {
      // Cells further than `max` from the diagonal are above `max` anyway.
      if (Math.abs(i - j) > max) {
        curr.push(max + 1)
        continue
      }
      const charB = b.charCodeAt(start + j - 1)
      let value = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + (charA === charB ? 0 : 1))
      if (i > 1 && j > 1 && charA === b.charCodeAt(start + j - 2) && a.charCodeAt(start + i - 2) === charB) {
        value = Math.min(value, prevPrev[j - 2] + 1)
      }
      curr.push(value)
      rowMin = Math.min(rowMin, value)
    }
    if (rowMin > max) return max + 1
    prevPrev = prev
    prev = curr
  }
  return Math.min(prev[width], max + 1)
}
