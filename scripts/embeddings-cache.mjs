import { createHash } from "node:crypto"

const keyOf = (texts) => createHash("sha256").update(JSON.stringify(texts)).digest("hex")

/**
 * Embeds the texts of each recipe, and reuses the vectors of the recipes whose texts are in `cache`.
 * `loadModel` runs only when a recipe is not in the cache.
 */
export async function embedWithCache(textsBySlug, cache, loadModel) {
  const vectors = {}
  const nextCache = {}
  let embed
  for (const [slug, texts] of Object.entries(textsBySlug)) {
    const key = keyOf(texts)
    if (!cache[key]) embed ??= await loadModel()
    vectors[slug] = nextCache[key] = cache[key] ?? (await embed(texts))
  }
  return { vectors, cache: nextCache }
}
