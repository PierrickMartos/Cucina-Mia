// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from "fs"
import { tmpdir } from "os"
import path from "path"
import sharp from "sharp"
import { makeAvifPhotos } from "../../scripts/vite-plugin-avif.ts"

const PHOTO = "images/recipes/cake/cover.webp"
const REAL_PHOTO = "public/images/recipes/pasta-carbonara/web.webp"
let dir: string
const run = () => makeAvifPhotos(path.join(dir, "public"), path.join(dir, "cache"))

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "avif-"))
  mkdirSync(path.join(dir, "public/images/recipes/cake"), { recursive: true })
})
afterEach(() => rmSync(dir, { recursive: true }))

// Slow encoder on a small CI machine
describe("AVIF copies made by the build", { timeout: 30_000 }, () => {
  it("makes a smaller AVIF of the same dimensions, and not for the recipe sources", async () => {
    await sharp(REAL_PHOTO).toFile(path.join(dir, "public", PHOTO))
    await sharp(REAL_PHOTO).toFile(path.join(dir, "public/images/recipes/cake/source.webp"))

    const { avif, webpOnly } = await run()
    expect([...avif.keys()]).toEqual(["images/recipes/cake/cover.avif"])
    expect(webpOnly).toEqual([])
    const file = avif.get("images/recipes/cake/cover.avif")!
    const [made, original] = await Promise.all([sharp(file).metadata(), sharp(REAL_PHOTO).metadata()])
    expect([made.compression, made.width, made.height]).toEqual(["av1", original.width, original.height])
    expect(statSync(file).size).toBeLessThan(statSync(path.join(dir, "public", PHOTO)).size * 0.9)
  })

  it("encodes a photo once, and again when it is replaced", async () => {
    await sharp(REAL_PHOTO).toFile(path.join(dir, "public", PHOTO))
    const first = await run()
    const before = readFileSync(first.avif.get("images/recipes/cake/cover.avif")!)
    expect(first.encoded).toBe(1)
    expect((await run()).encoded).toBe(0)

    await sharp(REAL_PHOTO).flop().toFile(path.join(dir, "public", PHOTO))
    const replaced = await run()
    expect(replaced.encoded).toBe(1)
    expect(readFileSync(replaced.avif.get("images/recipes/cake/cover.avif")!).equals(before)).toBe(false)
  })

  it("keeps the WebP of a photo that does not gain, also when the answer comes from the cache", async () => {
    // Already compressed as much as it can be: an AVIF of quality 50 is larger
    await sharp(REAL_PHOTO).webp({ quality: 1 }).toFile(path.join(dir, "public", PHOTO))
    for (const encoded of [1, 0]) {
      expect(await run()).toEqual({ avif: new Map(), webpOnly: [PHOTO], encoded })
    }
  })
})
