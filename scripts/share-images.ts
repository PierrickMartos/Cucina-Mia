import path from "path"
import { createHash } from "crypto"
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from "fs"
import sharp from "sharp"
import { SHARE_IMAGE_HEIGHT, SHARE_IMAGE_WIDTH } from "./share-page.ts"

// Kept well under WhatsApp's ~300 KB limit for large previews
const JPEG = { quality: 78, mozjpeg: true }
const BACKGROUND = "#FAF9F6"
// Illustrations are 800x600 SVGs: rasterise them at a density that covers 1200px wide
const SVG_DENSITY = 180
const SETTINGS = JSON.stringify([SHARE_IMAGE_WIDTH, SHARE_IMAGE_HEIGHT, JPEG, BACKGROUND, SVG_DENSITY])

async function writeShareImage(source: string, target: string) {
  // sharp remembers files by name: with the bytes, a replaced photo never gives the old image
  const photo = readFileSync(source)
  const input = source.endsWith(".svg") ? sharp(photo, { density: SVG_DENSITY }) : sharp(photo)
  await input
    .resize(SHARE_IMAGE_WIDTH, SHARE_IMAGE_HEIGHT, { fit: "cover", position: "attention" })
    .flatten({ background: BACKGROUND })
    .jpeg(JPEG)
    .toFile(`${target}.tmp`)
  // The rename keeps a stopped build from leaving half an image
  renameSync(`${target}.tmp`, target)
}

/**
 * Makes the link preview image of each photo, and keeps it in `cacheDir` under the content hash of the photo.
 * `files`: photo → image to serve. `made`: the number of images that were not in the cache.
 */
export async function makeShareImages(photos: string[], cacheDir: string) {
  mkdirSync(cacheDir, { recursive: true })
  const files = new Map<string, string>()
  const missing = new Map<string, string>()
  for (const photo of photos) {
    const hash = createHash("sha256").update(SETTINGS).update(readFileSync(photo)).digest("hex").slice(0, 32)
    const file = path.join(cacheDir, `${hash}.jpg`)
    files.set(photo, file)
    if (!existsSync(file)) missing.set(file, photo)
  }
  await Promise.all([...missing].map(([file, photo]) => writeShareImage(photo, file)))

  // Images of replaced photos
  const used = new Set([...files.values()].map((file) => path.basename(file)))
  for (const name of readdirSync(cacheDir)) if (!used.has(name)) rmSync(path.join(cacheDir, name))
  return { files, made: missing.size }
}
