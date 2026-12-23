/** Puts a photo in the page that is still downloading. `finish` ends the download. */
export function pendingPhoto({ top = 100 } = {}) {
  const img = document.createElement("img")
  let complete = false
  Object.defineProperty(img, "complete", { get: () => complete })
  img.getBoundingClientRect = () => new DOMRect(0, top, 300, 200)
  document.body.append(img)
  return {
    remove: () => img.remove(),
    finish: (event: "load" | "error") => {
      complete = true
      img.dispatchEvent(new Event(event))
    },
  }
}
