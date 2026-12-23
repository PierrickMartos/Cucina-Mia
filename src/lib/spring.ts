const STIFFNESS = 400
const DAMPING = 30
// With a mass of 1
const DECAY = DAMPING / 2
const FREQUENCY = Math.sqrt(STIFFNESS - DECAY ** 2)
const STEP_MS = 10
/** The spring is at rest by then: less than 0.1 % of the distance is left. */
const DURATION_MS = 640

/** Share of the distance covered after `ms`, for a spring that starts at rest. It goes a little over 1, then comes back. */
export function springProgress(ms: number) {
  const s = ms / 1000
  return 1 - Math.exp(-DECAY * s) * (Math.cos(FREQUENCY * s) + (DECAY / FREQUENCY) * Math.sin(FREQUENCY * s))
}

type Box = Pick<DOMRect, "x" | "y" | "width" | "height">

/** Moves the element from the box `from` to `to`, the box where the layout puts it. */
export function springFrom(el: Element, from: Box, to: Box) {
  if (!el.animate || !to.width || !to.height) return
  const dx = from.x + from.width / 2 - (to.x + to.width / 2)
  const dy = from.y + from.height / 2 - (to.y + to.height / 2)
  const sx = from.width / to.width - 1
  const sy = from.height / to.height - 1
  const frames: Keyframe[] = []
  for (let ms = 0; ms < DURATION_MS; ms += STEP_MS) {
    const left = 1 - springProgress(ms)
    frames.push({ transform: `translate(${dx * left}px, ${dy * left}px) scale(${1 + sx * left}, ${1 + sy * left})` })
  }
  frames.push({ transform: "translate(0px, 0px) scale(1, 1)" })
  el.animate(frames, DURATION_MS)
}
