import { useEffect, useSyncExternalStore } from "react"
import { loadRecipe, loadRecipeIndex } from "@/lib/recipeData"
import { preloadPhoto } from "@/lib/photo"
import { useFavorites } from "@/lib/savedRecipes"
import { useLocation } from "react-router-dom"
import { afterPhotos, runInBackground } from "@/lib/background"

const BASE = import.meta.env.BASE_URL

/** Registers `sw.js` (built by scripts/vite-plugin-service-worker.ts) in production builds. */
export function registerServiceWorker() {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return
  const register = () => {
    navigator.serviceWorker
      .register(`${BASE}sw.js`, { scope: BASE })
      .then((registration) => {
        watchForUpdates(registration)
        // The page comes from the cache, and the browser can wait a long time before it checks by itself
        if (navigator.serviceWorker.controller) return registration.update()
      })
      .catch(() => { /* Unsupported, blocked or offline */ })
  }
  // The install downloads the whole app shell again
  const start = () => { afterPhotos(register) }
  if (document.readyState === "complete") start()
  else window.addEventListener("load", start, { once: true })
}

let updateReady = false

/** Marks the page as out of date when a new deploy takes over, so the next page change loads it. */
export function watchForUpdates(registration: ServiceWorkerRegistration) {
  const container = navigator.serviceWorker
  let controlled = container.controller !== null
  container.addEventListener("controllerchange", () => {
    // The first install takes control of a page that already runs the latest build
    if (controlled) updateReady = true
    controlled = true
  })
  // A home screen app is resumed, not opened again, so the browser does not check for a new deploy by itself
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") registration.update().catch(() => {})
  })
}

/** Reloads between two pages, never in the middle of one (a recipe being cooked, a search being typed). */
export function reloadIfUpdated() {
  if (updateReady) window.location.reload()
}

/** Loads a new deploy when the user goes to another page. */
export function useReloadOnUpdate() {
  const { pathname } = useLocation()
  useEffect(() => reloadIfUpdated(), [pathname])
}

function saveData() {
  return (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true
}

// Favourites already made available offline during this session
const warmed = new Set<string>()

/**
 * Favourites are the recipes most likely to be cooked: fetch their data and cover photo once the
 * browser is idle, so the service worker has them even if they were saved from a card and never opened.
 */
export function useOfflineFavorites() {
  const favorites = useFavorites()
  useEffect(() => {
    const missing = favorites.filter((slug) => !warmed.has(slug))
    if (missing.length === 0 || !navigator.serviceWorker?.controller || saveData()) return
    return runInBackground(() => {
      loadRecipeIndex()
        .then((recipes) => {
          const bySlug = new Map(recipes.map((r) => [r.slug, r]))
          for (const slug of missing) {
            const recipe = bySlug.get(slug)
            if (!recipe || warmed.has(slug)) continue
            warmed.add(slug)
            loadRecipe(slug).catch(() => warmed.delete(slug))
            preloadPhoto(`${BASE}${recipe.images.cover}`)
          }
        })
        .catch(() => {})
    }, 10_000)
  }, [favorites])
}

function subscribeOnline(listener: () => void) {
  window.addEventListener("online", listener)
  window.addEventListener("offline", listener)
  return () => {
    window.removeEventListener("online", listener)
    window.removeEventListener("offline", listener)
  }
}

export function useOnline() {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true)
}
