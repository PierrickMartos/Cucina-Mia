export interface Vector {
  s: number
  v: string
}
/** Hash of the texts of a recipe → one vector per text. */
export type EmbeddingsCache = Record<string, Vector[]>
export function embedWithCache(
  textsBySlug: Record<string, string[]>,
  cache: EmbeddingsCache,
  loadModel: () => Promise<(texts: string[]) => Promise<Vector[]>>
): Promise<{ vectors: Record<string, Vector[]>; cache: EmbeddingsCache }>
