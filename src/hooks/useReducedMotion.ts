import { useState } from "react"

/** Read once per mount: a change of the setting applies to the next page, never in the middle of a movement. */
export function useReducedMotion() {
  const [reduced] = useState(() => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false)
  return reduced
}
