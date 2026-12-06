import { Routes, Route } from "react-router-dom"
import { lazy, Suspense, useEffect, type ReactNode } from "react"
import { Layout } from "./components/Layout"
import { HomePage } from "./pages/HomePage"
// Kept in the main bundle: shared recipe links land here, a separate chunk would add a round trip
import { RecipePage } from "./pages/RecipePage"
import { runWhenIdle } from "./lib/utils"
import { useShareableAddress } from "./lib/shareableAddress"
import { useScrollRestoration } from "./lib/scrollRestoration"
import { useOfflineFavorites, useReloadOnUpdate } from "./lib/serviceWorker"

// Secondary pages are split out of the main bundle so the first page renders sooner.
const loadRecipesPage = () => import("./pages/RecipesPage")
const loadAboutPage = () => import("./pages/AboutPage")
const loadPantryPage = () => import("./pages/PantryPage")
const loadFavoritesPage = () => import("./pages/FavoritesPage")
const RecipesPage = lazy(() => loadRecipesPage().then((m) => ({ default: m.RecipesPage })))
const FavoritesPage = lazy(() => loadFavoritesPage().then((m) => ({ default: m.FavoritesPage })))
const AboutPage = lazy(() => loadAboutPage().then((m) => ({ default: m.AboutPage })))
const PantryPage = lazy(() => loadPantryPage().then((m) => ({ default: m.PantryPage })))

// Once the first page is up, fetch the other pages in the background so navigating stays instant.
function usePrefetchPages() {
  useEffect(() => {
    return runWhenIdle(() => {
      for (const load of [loadRecipesPage, loadFavoritesPage, loadAboutPage, loadPantryPage]) load().catch(() => {})
    }, 3000)
  }, [])
}

function Page({ children }: { children: ReactNode }) {
  return <Suspense fallback={null}>{children}</Suspense>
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
        <Route path="/recipes" element={<Page><RecipesPage /></Page>} />
        <Route path="/recipe/:slug" element={<RecipePage />} />
        <Route path="/favorites" element={<Page><FavoritesPage /></Page>} />
        <Route path="/about" element={<Page><AboutPage /></Page>} />
        <Route path="/pantry" element={<Page><PantryPage /></Page>} />
      </Route>
    </Routes>
    </>
  )
}
