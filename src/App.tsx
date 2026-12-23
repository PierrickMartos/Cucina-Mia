import { Routes, Route } from "react-router-dom"
import { useEffect } from "react"
import { Layout } from "./components/Layout"
import { HomePage } from "./pages/HomePage"
// Kept in the main bundle: shared recipe links land here, a separate chunk would add a round trip
import { RecipePage } from "./pages/RecipePage"
import { lazyPage } from "./lib/lazyPage"
import { runInBackground } from "./lib/background"
import { useShareableAddress } from "./lib/shareableAddress"
import { useScrollRestoration } from "./lib/scrollRestoration"
import { useOfflineFavorites, useReloadOnUpdate } from "./lib/serviceWorker"

// Secondary pages are split out of the main bundle so the first page renders sooner.
const recipesPage = lazyPage(() => import("./pages/RecipesPage").then((m) => m.RecipesPage))
const favoritesPage = lazyPage(() => import("./pages/FavoritesPage").then((m) => m.FavoritesPage))
const aboutPage = lazyPage(() => import("./pages/AboutPage").then((m) => m.AboutPage))
const pantryPage = lazyPage(() => import("./pages/PantryPage").then((m) => m.PantryPage))

const PAGES = new Map(Object.entries({ recipes: recipesPage, favorites: favoritesPage, about: aboutPage, pantry: pantryPage }))

// The app opens on one of these pages: ask for its chunk before the first render
const landing = /^#\/(\w+)/.exec(window.location.hash)?.[1]
if (landing) PAGES.get(landing)?.preload().catch(() => { /* The page asks again and reports the failure */ })

// Once the first page is up, fetch the other pages in the background so navigating stays instant.
function usePrefetchPages() {
  useEffect(() => {
    return runInBackground(() => {
      for (const { preload } of PAGES.values()) preload().catch(() => {})
    }, 3000)
  }, [])
}

export default function App() {
  usePrefetchPages()
  useShareableAddress()
  useScrollRestoration()
  useOfflineFavorites()
  useReloadOnUpdate()
  return (
    <>
      <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/recipes" element={<recipesPage.Page />} />
        <Route path="/recipe/:slug" element={<RecipePage />} />
        <Route path="/favorites" element={<favoritesPage.Page />} />
        <Route path="/about" element={<aboutPage.Page />} />
        <Route path="/pantry" element={<pantryPage.Page />} />
      </Route>
    </Routes>
    </>
  )
}
