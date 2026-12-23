import path from "path"
import { createHash } from "crypto"
import { existsSync, readdirSync, readFileSync } from "fs"
import type { Plugin } from "vite"

// Public files the app needs before any recipe is opened. Recipe data and photos are cached
// as they are viewed (and favourites ahead of time, see src/lib/serviceWorker.ts).
const PUBLIC_PRECACHE = [
  "",
  "site.webmanifest",
  "favicon.svg",
  "favicon-32x32.png",
  "favicon-192x192.png",
  "apple-touch-icon.png",
  "data/recipes/index.json",
  "data/recipes-index/fr.json",
  "data/recipes-index/en.json",
  "data/recipes-index/it.json",
  "images/empty-state.webp",
]

// The semantic search (worker, ONNX runtime) is large and needs the network for its model anyway:
// offline the search falls back to lexical results, so it is left out of the precache.
const MAX_PRECACHED_FILE_BYTES = 1024 * 1024
const SKIPPED_FILES = [/\.html$/, /\.wasm$/, /\.map$/, /semantic\.worker/]

// Recipe sources are removed from the build (see vite.config.ts)
const MEDIA_DIRS = ["images", "sounds"]
const isSource = (file: string) => path.basename(file).startsWith("source")

function filesIn(root: string, dir: string): string[] {
  if (!existsSync(path.join(root, dir))) return []
  return readdirSync(path.join(root, dir), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)).split(path.sep).join("/"))
    .sort()
}

const contentHash = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 8)

/** Emits `sw.js` with the build's file list, so the app shell works offline from the first visit. */
export function serviceWorker(): Plugin {
  let base = "/"
  let publicDir = "public"

  return {
    name: "service-worker",
    apply: "build",
    configResolved(config) {
      base = config.base
      publicDir = config.publicDir
    },
    generateBundle: {
      // After Vite wrote index.html
      order: "post",
      handler(_, bundle) {
        const built = Object.values(bundle)
          .filter((file) => {
            if (SKIPPED_FILES.some((pattern) => pattern.test(file.fileName))) return false
            const size = file.type === "chunk" ? Buffer.byteLength(file.code) : Buffer.byteLength(file.source)
            return size <= MAX_PRECACHED_FILE_BYTES
          })
          .map((file) => file.fileName)
          .sort()
        const precache = [...PUBLIC_PRECACHE.filter((p) => p === "" || existsSync(path.join(publicDir, p))), ...built]

        const template = readFileSync(path.resolve(__dirname, "service-worker.js"), "utf8")
        const media = Object.fromEntries(
          MEDIA_DIRS.flatMap((dir) => filesIn(publicDir, dir)).filter((file) => !isSource(file)).map((file) => [file, contentHash(path.join(publicDir, file))])
        )
        const page = bundle["index.html"]
        if (page?.type !== "asset") throw new Error("index.html is missing from the build")
        // A new version whenever the page, the bundle, a recipe, a photo or the worker itself changes: open pages then reload
        const hash = createHash("sha256").update(template).update(precache.join("\n")).update(JSON.stringify(media)).update(page.source)
        for (const file of ["data/recipes", "data/recipes-index"].flatMap((dir) => filesIn(publicDir, dir))) hash.update(readFileSync(path.join(publicDir, file)))
        const version = hash.digest("hex").slice(0, 12)

        this.emitFile({
          type: "asset",
          fileName: "sw.js",
          source: `self.__BUILD__ = ${JSON.stringify({ version, base, precache, media })};\n${template}`,
        })
      },
    },
  }
}
