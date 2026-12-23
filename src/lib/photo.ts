/**
 * The AVIF copies of a list of photos (one URL or a srcset). Undefined when the browser must use the WebP:
 * the build has no AVIF (dev, tests), or one of the photos has no AVIF copy.
 * VITE_WEBP_ONLY comes from scripts/vite-plugin-avif.ts.
 */
export function avifSrcSet(srcSet: string): string | undefined {
  const webpOnly = import.meta.env.VITE_WEBP_ONLY as string | undefined
  if (webpOnly === undefined) return undefined
  const urls = srcSet.split(", ").map((candidate) => candidate.split(" ")[0])
  const hasAvif = (url: string) => url.endsWith(".webp") && !webpOnly.split(" ").includes(url.slice(import.meta.env.BASE_URL.length))
  return urls.every(hasAvif) ? srcSet.replaceAll(".webp", ".avif") : undefined
}

/** Downloads a photo ahead of time, in the format that the page will show. */
export function preloadPhoto(src: string) {
  const img = new Image()
  const avif = avifSrcSet(src)
  if (avif) {
    // The browser chooses in a <picture>, also outside the page
    const picture = document.createElement("picture")
    const source = document.createElement("source")
    source.type = "image/avif"
    source.srcset = avif
    picture.append(source, img)
  }
  img.src = src
}
