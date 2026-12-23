import sharp from "sharp"

const WINDOW = 11
const WEIGHTS = (() => {
  const gauss = Array.from({ length: WINDOW }, (_, i) => Math.exp(-((i - 5) ** 2) / (2 * 1.5 ** 2)))
  const sum = gauss.reduce((a, b) => a + b)
  return gauss.flatMap((a) => gauss.map((b) => (a * b) / (sum * sum)))
})()
// One window out of 16 gives the same mean, much faster
const STRIDE = 4
const C1 = (0.01 * 255) ** 2
const C2 = (0.03 * 255) ** 2

/** Brightness of the photo, shrunk so that its small side has about 256 pixels: the eye does not see finer errors. */
async function brightness(photo: Buffer) {
  const { data, info } = await sharp(photo).removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true })
  const shrink = Math.max(1, Math.round(Math.min(info.width, info.height) / 256))
  const width = Math.floor(info.width / shrink)
  const height = Math.floor(info.height / shrink)
  const values = new Float64Array(width * height)
  for (let y = 0; y < height * shrink; y++) {
    for (let x = 0; x < width * shrink; x++) {
      const i = (y * info.width + x) * 3
      values[Math.floor(y / shrink) * width + Math.floor(x / shrink)] += (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / shrink ** 2
    }
  }
  return { values, width, height }
}

/** SSIM (structural similarity) of two photos of the same size: 1 when they are identical, about 0.98 when a difference starts to show. */
export async function similarity(original: Buffer, copy: Buffer): Promise<number> {
  const [a, b] = await Promise.all([brightness(original), brightness(copy)])
  let total = 0
  let windows = 0
  for (let top = 0; top + WINDOW <= a.height; top += STRIDE) {
    for (let left = 0; left + WINDOW <= a.width; left += STRIDE) {
      let meanA = 0, meanB = 0, squareA = 0, squareB = 0, product = 0
      for (let i = 0; i < WEIGHTS.length; i++) {
        const at = (top + Math.floor(i / WINDOW)) * a.width + left + (i % WINDOW)
        const p = a.values[at]
        const q = b.values[at]
        const w = WEIGHTS[i]
        meanA += w * p
        meanB += w * q
        squareA += w * p * p
        squareB += w * q * q
        product += w * p * q
      }
      const contrast = squareA - meanA ** 2 + squareB - meanB ** 2
      total += ((2 * meanA * meanB + C1) * (2 * (product - meanA * meanB) + C2)) / ((meanA ** 2 + meanB ** 2 + C1) * (contrast + C2))
      windows++
    }
  }
  return total / windows
}
