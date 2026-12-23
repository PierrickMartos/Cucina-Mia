import type { RecipeSummary } from "@/types/recipe"
import { runWhenIdle } from "@/lib/utils"
import { LexicalIndex, buildSearchDocuments, buildTagAliases, type SearchExtras } from "./index"

const SLICE_MS = 4

interface Build {
  recipes: RecipeSummary[]
  extras: SearchExtras
  index: LexicalIndex
  /** How many recipes are in the index. */
  done: number
}

// The last index, shared by every page for the whole session.
let current: Build | null = null

function buildFor(recipes: RecipeSummary[], extras: SearchExtras): Build {
  if (current?.recipes !== recipes || current.extras !== extras) {
    current = { recipes, extras, index: new LexicalIndex([], buildTagAliases(recipes)), done: 0 }
  }
  return current
}

function addNextRecipe(build: Build) {
  const [document] = buildSearchDocuments([build.recipes[build.done]], build.extras)
  build.index.add(document)
  build.done++
}

/** The complete index: does at once whatever warmSearchIndex has not done yet. */
export function finishSearchIndex(recipes: RecipeSummary[], extras: SearchExtras): LexicalIndex {
  const build = buildFor(recipes, extras)
  while (build.done < recipes.length) addNextRecipe(build)
  return build.index
}

/** Builds the index ahead of the first search, in short slices while the browser is idle. Returns a cancel function. */
export function warmSearchIndex(recipes: RecipeSummary[], extras: SearchExtras): () => void {
  if (recipes.length === 0) return () => {}
  let cancel = runWhenIdle(function slice() {
    const end = performance.now() + SLICE_MS
    const build = buildFor(recipes, extras)
    while (build.done < recipes.length && performance.now() < end) addNextRecipe(build)
    if (build.done < recipes.length) cancel = runWhenIdle(slice, 100)
  })
  return () => cancel()
}
