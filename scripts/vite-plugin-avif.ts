import path from "path"
import { createHash } from "crypto"
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync, rmSync } from "fs"
import { availableParallelism } from "os"
import sharp from "sharp"
import type { Plugin } from "vite"
import { similarity } from "./photo-similarity.ts"

const EFFORT = 6
// A photo moves to the next quality when the AVIF looks different from its WebP
const QUALITIES = [50, 60, 70]
const MIN_SIMILARITY = 0.981
// Below this gain the page keeps the WebP
const MAX_SIZE_RATIO = 0.9
const SETTINGS = JSON.stringify([EFFORT, QUALITIES, MIN_SIMILARITY, MAX_SIZE_RATIO])

const CACHE_DIR = ".cache/avif"

async function encode(webp: Buffer): Promise<Buffer | undefined> {
  for (const quality of QUALITIES) {
    const avif = await sharp(webp).avif({ quality, effort: EFFORT }).toBuffer()
    if (avif.length > webp.length * MAX_SIZE_RATIO) return undefined
    if ((await similarity(webp, avif)) >= MIN_SIMILARITY) return avif
  }
  return undefined
}

function photosIn(publicDir: string) {
  return readdirSync(path.join(publicDir, "images"), { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".webp") && !path.basename(file).startsWith("source"))
    .map((file) => `images/${file.split(path.sep).join("/")}`)
    .sort()
}

/**
 * Makes the AVIF copy of every WebP photo in `publicDir`, and keeps it in `cacheDir` under the content hash of the WebP.
 * `avif`: path on the site → file to serve. `webpOnly`: the photos that must stay WebP. `encoded`: the photos that were not in the cache.
 */
export async function makeAvifPhotos(publicDir: string, cacheDir: string) {
  mkdirSync(cacheDir, { recursive: true })
  const cached = new Map<string, Promise<void>>()
  let encoded = 0
  const avif = new Map<string, string>()
  const webpOnly: string[] = []

  async function encodeInto(file: string, webp: Buffer) {
    encoded++
    // An empty file remembers that the photo does not gain. The rename keeps a stopped build from leaving half a photo
    writeFileSync(`${file}.tmp`, (await encode(webp)) ?? "")
    renameSync(`${file}.tmp`, file)
  }

  const photos = photosIn(publicDir)
  const queue = photos.values()
  async function work() {
    for (const photo of queue) {
      const webp = readFileSync(path.join(publicDir, photo))
      const file = path.join(cacheDir, `${createHash("sha256").update(SETTINGS).update(webp).digest("hex").slice(0, 32)}.avif`)
      // Some recipes share a photo
      if (!cached.has(file)) cached.set(file, existsSync(file) ? Promise.resolve() : encodeInto(file, webp))
      await cached.get(file)
      if (statSync(file).size > 0) avif.set(photo.replace(/webp$/, "avif"), file)
      else webpOnly.push(photo)
    }
  }
  await Promise.all(Array.from({ length: availableParallelism() }, work))

  // Copies of replaced photos
  for (const name of readdirSync(cacheDir)) if (!cached.has(path.join(cacheDir, name))) rmSync(path.join(cacheDir, name))
  return { avif, webpOnly: webpOnly.sort(), encoded }
}

/** Puts the photos without an AVIF copy in the script of index.html. `undefined`: the build has no AVIF at all. */
export function insertWebpOnly(html: string, webpOnly?: string[]): string {
  return html.replace("%WEBP_ONLY%", webpOnly ? webpOnly.join(" ") : "*")
}

/** Adds an AVIF copy of the photos to the build. The WebP in public/ stays the only source. */
export function avifPhotos(): Plugin {
  let outDir = "dist"
  let made: Awaited<ReturnType<typeof makeAvifPhotos>> | undefined
  return {
    name: "avif-photos",
    async config(config, { command }) {
      if (command !== "build") return
      const root = config.root ?? process.cwd()
      const start = Date.now()
      made = await makeAvifPhotos(path.resolve(root, config.publicDir || "public"), path.resolve(root, CACHE_DIR))
      console.log(`AVIF: ${made.avif.size} photos, ${made.encoded} encoded in ${((Date.now() - start) / 1000).toFixed(1)} s, ${made.webpOnly.length} kept as WebP`)
      return { define: { "import.meta.env.VITE_WEBP_ONLY": JSON.stringify(made.webpOnly.join(" ")) } }
    },
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir)
    },
    transformIndexHtml: (html) => insertWebpOnly(html, made?.webpOnly),
    closeBundle() {
      for (const [file, source] of made?.avif ?? []) copyFileSync(source, path.join(outDir, file))
    },
  }
}
