import { useEffect, useState } from "react"
import { dismissInstallBanner, shouldShowInstallBanner } from "@/lib/installPrompt"
import { lazyPage } from "@/lib/lazyPage"
import { runWhenIdle } from "@/lib/utils"

const panel = lazyPage(() => import("./InstallBannerPanel").then((m) => m.InstallBannerPanel))

/** Invites iPhone visitors browsing in Safari to add Cucina Mia to their home screen */
export function InstallBanner() {
  const [state, setState] = useState<"waiting" | "visible" | "closed">("waiting")

  // Shown a moment after the page has loaded, not in the way of the first paint
  useEffect(() => {
    if (!shouldShowInstallBanner()) return
    const cancel = runWhenIdle(() => { panel.preload().catch(() => {}) }, 1000)
    const id = window.setTimeout(() => setState("visible"), 1500)
    return () => {
      cancel()
      window.clearTimeout(id)
    }
  }, [])

  function close() {
    dismissInstallBanner()
    setState("closed")
  }

  if (state === "waiting") return null
  return <panel.Page visible={state === "visible"} onClose={close} onLoadError={() => setState("waiting")} />
}
