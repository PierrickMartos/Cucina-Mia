import { pageDataPending } from "@/lib/recipeData"
import { scroller } from "@/lib/scrollRestoration"
import { runWhenIdle } from "@/lib/utils"

/** A photo that never ends must not hold back the offline support for ever. */
const MAX_WAIT_MS = 10_000
const CHECK_MS = 100

interface Waiter {
  callback: () => void
  deadline: number
}

const waiters = new Set<Waiter>()
let timer: ReturnType<typeof setTimeout> | undefined

function onScreen(img: HTMLImageElement) {
  const { top, bottom, left, right, width } = img.getBoundingClientRect()
  return width > 0 && bottom >= 0 && right >= 0 && top <= window.innerHeight && left <= window.innerWidth
}

/** lazyPage() renders nothing until its script is there. */
function pageMissing() {
  return scroller()?.firstElementChild?.childElementCount === 0
}

function photosPending() {
  // The photos are only in the page once its script and its data are there
  return pageMissing() || pageDataPending() || [...document.images].some((img) => !img.complete && onScreen(img))
}

function check() {
  timer = undefined
  const pending = photosPending()
  for (const waiter of [...waiters]) {
    if (pending && performance.now() < waiter.deadline) continue
    waiters.delete(waiter)
    waiter.callback()
  }
  if (waiters.size > 0) timer ??= setTimeout(check, CHECK_MS)
}

/** Runs `callback` once the photos on screen have loaded or failed, after 10 s at the latest. Returns a cancel function. */
export function afterPhotos(callback: () => void): () => void {
  const waiter = { callback, deadline: performance.now() + MAX_WAIT_MS }
  waiters.add(waiter)
  // Not now: the caller can be in the middle of a render, and the check measures the page
  timer ??= setTimeout(check)
  return () => { waiters.delete(waiter) }
}

/** For downloads that nobody waits for: they leave the connection to the photos on screen, then to the user. */
export function runInBackground(callback: () => void, timeout?: number): () => void {
  let cancelIdle = () => {}
  const cancelWait = afterPhotos(() => { cancelIdle = runWhenIdle(callback, timeout) })
  return () => {
    cancelWait()
    cancelIdle()
  }
}
