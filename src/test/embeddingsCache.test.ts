// @vitest-environment node
import { embedWithCache, type EmbeddingsCache } from "../../scripts/embeddings-cache.mjs"

// Stands for the embedding model: the length of each text
async function run(texts: Record<string, string[]>, cache: EmbeddingsCache) {
  const embedded: string[] = []
  let modelLoads = 0
  const result = await embedWithCache(texts, cache, async () => {
    modelLoads++
    return async (batch: string[]) => {
      embedded.push(...batch)
      return batch.map((text) => ({ s: text.length, v: "" }))
    }
  })
  return { ...result, embedded, modelLoads }
}

describe("embeddings kept from one build to the next", () => {
  it("does not load the model when no recipe changed", async () => {
    const first = await run({ cake: ["gâteau", "cake"], soup: ["soupe"] }, {})
    const second = await run({ cake: ["gâteau", "cake"], soup: ["soupe"] }, first.cache)
    expect(second.modelLoads).toBe(0)
    expect(second.vectors).toEqual({ cake: [{ s: 6, v: "" }, { s: 4, v: "" }], soup: [{ s: 5, v: "" }] })
  })

  it("embeds only the recipe that changed", async () => {
    const first = await run({ cake: ["gâteau"], soup: ["soupe"] }, {})
    const second = await run({ cake: ["gâteau au citron"], soup: ["soupe"] }, first.cache)
    expect(second.embedded).toEqual(["gâteau au citron"])
    expect(second.modelLoads).toBe(1)
    expect(second.vectors.cake).toEqual([{ s: 16, v: "" }])
  })

  it("forgets a deleted recipe", async () => {
    const first = await run({ cake: ["gâteau"], soup: ["soupe"] }, {})
    const second = await run({ cake: ["gâteau"] }, first.cache)
    expect(Object.keys(second.vectors)).toEqual(["cake"])
    expect(Object.keys(second.cache)).toHaveLength(1)
  })
})
