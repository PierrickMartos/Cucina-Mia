// @vitest-environment node
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "fs"
import { tmpdir } from "os"
import path from "path"
import sharp from "sharp"
import { makeShareImages } from "../../scripts/share-images.ts"

const REAL_PHOTO = "public/images/recipes/pasta-carbonara/web.webp"
let dir: string
let photo: string
const run = (photos = [photo]) => makeShareImages(photos, path.join(dir, "cache"))

beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "share-"))
  mkdirSync(path.join(dir, "photos"))
  photo = path.join(dir, "photos/web.webp")
  await sharp(REAL_PHOTO).toFile(photo)
})
afterEach(() => rmSync(dir, { recursive: true }))

describe("link preview images made by the build", () => {
  it("makes a 1200x630 JPEG", async () => {
    const { files } = await run()
    const { format, width, height } = await sharp(files.get(photo)!).metadata()
    expect([format, width, height]).toEqual(["jpeg", 1200, 630])
  })

  it("makes an image once, and again when the photo is replaced", async () => {
    const first = await run()
    const before = readFileSync(first.files.get(photo)!)
    expect(first.made).toBe(1)
    expect((await run()).made).toBe(0)

    await sharp(REAL_PHOTO).flop().toFile(photo)
    const replaced = await run()
    expect(replaced.made).toBe(1)
    expect(readFileSync(replaced.files.get(photo)!).equals(before)).toBe(false)
  })

  it("makes one image for two recipes that share a photo", async () => {
    const copy = path.join(dir, "photos/copy.webp")
    copyFileSync(photo, copy)
    const { files, made } = await run([photo, copy])
    expect(made).toBe(1)
    expect(files.get(copy)).toBe(files.get(photo))
  })
})
