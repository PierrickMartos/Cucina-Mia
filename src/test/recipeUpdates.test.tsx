import { act, render, screen } from "@testing-library/react"
import type { ComponentType } from "react"

const recipe = (slug: string, title: string, en?: string) => ({
  slug,
  title,
  description: "",
  images: { cover: `images/recipes/${slug}/cover.webp`, web: `images/recipes/${slug}/web.webp` },
  prepTime: 10,
  cookTime: 10,
  servings: 2,
  difficulty: "Facile",
  category: "Dolci",
  tags: [],
  ...(en && { translations: { en: { title: en } } }),
})

// The network and the service worker's messages are the boundary here: both are faked
let files: Record<string, unknown>
let hold: Promise<void> | undefined
let worker: EventTarget

const announce = (path: string, missing?: boolean) =>
  act(async () => {
    worker.dispatchEvent(new MessageEvent("message", { data: { type: "data-changed", path, missing } }))
  })

async function open(page: "favorites" | "recipe" | "home", slug = "") {
  const { MemoryRouter, Routes, Route } = await import("react-router-dom")
  const pages = {
    recipe: async () => (await import("@/pages/RecipePage")).RecipePage,
    favorites: async () => (await import("@/pages/FavoritesPage")).FavoritesPage,
    home: async () => (await import("@/pages/HomePage")).HomePage,
  }
  const Page: ComponentType = await pages[page]()
  render(
    <MemoryRouter initialEntries={[`/${slug}`]}>
      <Routes>
        <Route path="/:slug?" element={<Page />} />
      </Routes>
    </MemoryRouter>
  )
}

async function setLanguage(lang: string) {
  const { default: i18n } = await import("@/i18n")
  await act(async () => { await i18n.changeLanguage(lang) })
}

beforeEach(async () => {
  vi.resetModules()
  worker = new EventTarget()
  Object.defineProperty(navigator, "serviceWorker", { value: worker, configurable: true })
  localStorage.clear()
  delete window.earlyData
  localStorage.setItem("cucina-mia:favorites", JSON.stringify(["cake", "pie"]))
  files = {}
  hold = undefined
  globalThis.fetch = (async (url: string) => {
    const path = String(url).replace(/^.*?data\//, "data/")
    const body = files[path]
    await hold
    return body ? { ok: true, status: 200, json: async () => body } : { ok: false, status: 404 }
  }) as typeof fetch
  await setLanguage("fr")
})

afterEach(() => {
  Reflect.deleteProperty(navigator, "serviceWorker")
})

describe("recipe data updates", () => {
  it("shows a new recipe once the worker announces it, without going back to loading", async () => {
    files["data/recipes-index/fr.json"] = [recipe("cake", "Gâteau")]
    await open("favorites")
    expect(await screen.findByText("Gâteau")).toBeInTheDocument()

    files["data/recipes-index/fr.json"] = [recipe("cake", "Gâteau"), recipe("pie", "Tarte")]
    let release = () => {}
    hold = new Promise((resolve) => { release = resolve })
    await announce("data/recipes-index/fr.json")
    expect(screen.getByText("Gâteau")).toBeInTheDocument()

    await act(async () => release())
    expect(await screen.findByText("Tarte")).toBeInTheDocument()
    expect(screen.getByText("Gâteau")).toBeInTheDocument()
  })

  it("shows the new data when the announcement comes before the first answer", async () => {
    files["data/recipes-index/fr.json"] = [recipe("cake", "Ancien")]
    let release = () => {}
    hold = new Promise((resolve) => { release = resolve })
    await open("favorites")
    files["data/recipes-index/fr.json"] = [recipe("cake", "Nouveau")]
    await announce("data/recipes-index/fr.json")
    await act(async () => release())
    expect(await screen.findByText("Nouveau")).toBeInTheDocument()
    expect(screen.queryByText("Ancien")).not.toBeInTheDocument()
  })

  it("shows the new data when the announcement comes before the page asks for the file", async () => {
    // index.html preloads the file: the first fetch of the page gets the old copy
    await import("@/lib/recipeData")
    await announce("data/recipes-index/fr.json")
    const answers = [[recipe("cake", "Ancien")], [recipe("cake", "Nouveau")]]
    globalThis.fetch = (async () => ({ ok: true, status: 200, json: async () => answers.shift() })) as unknown as typeof fetch
    await open("favorites")
    expect(await screen.findByText("Nouveau")).toBeInTheDocument()
  })

  it("shows the data that index.html asked for from the first render", async () => {
    window.earlyData = {
      "data/recipes-index/fr.json": Promise.resolve({ ok: true, status: 200, json: async () => [recipe("cake", "Gâteau")] }),
    }
    globalThis.fetch = () => new Promise(() => {})
    await open("favorites")
    expect(screen.getByText("Gâteau")).toBeInTheDocument()
  })

  it("says that an open recipe is gone when the worker finds that it was deleted", async () => {
    files["data/recipes/cake.json"] = { ...recipe("cake", "Gâteau"), ingredients: [], steps: [] }
    files["data/recipes-index/fr.json"] = [recipe("cake", "Gâteau")]
    await open("recipe", "cake")
    expect((await screen.findAllByText("Gâteau")).length).toBeGreaterThan(0)
    await announce("data/recipes/cake.json", true)
    expect(screen.getByText("Recette introuvable")).toBeInTheDocument()
  })
})

describe("index of the current language", () => {
  it.each([["en-US", "en", "Cake"], ["de", "fr", "Gâteau"]])("%s reads the %s file", async (lang, file, title) => {
    files[`data/recipes-index/${file}.json`] = [recipe("cake", "Gâteau", file === "en" ? "Cake" : undefined)]
    await setLanguage(lang)
    await open("favorites")
    expect(await screen.findByText(title)).toBeInTheDocument()
  })

  it("uses the full index when the file of the language fails", async () => {
    files["data/recipes/index.json"] = [recipe("cake", "Gâteau", "Cake")]
    await setLanguage("en")
    await open("favorites")
    expect(await screen.findByText("Cake")).toBeInTheDocument()
  })

  it("keeps the list on screen while the file of the new language loads", async () => {
    files["data/recipes-index/fr.json"] = [recipe("cake", "Gâteau")]
    files["data/recipes-index/en.json"] = [recipe("cake", "Gâteau", "Cake")]
    await open("favorites")
    expect(await screen.findByText("Gâteau")).toBeInTheDocument()

    let release = () => {}
    hold = new Promise((resolve) => { release = resolve })
    await setLanguage("en")
    expect(screen.getByText("Gâteau")).toBeInTheDocument()
    await act(async () => release())
    expect(await screen.findByText("Cake")).toBeInTheDocument()
  })

  it("still finds a recipe by its name in another language", async () => {
    files["data/recipes-index/fr.json"] = [recipe("cake", "Sablé"), recipe("pie", "Tarte")]
    files["data/recipes/index.json"] = [recipe("cake", "Sablé", "Shortbread"), recipe("pie", "Tarte", "Pie")]
    await open("home", "?q=shortbread")
    expect(await screen.findByText("Sablé")).toBeInTheDocument()
    expect(screen.queryByText("Tarte")).not.toBeInTheDocument()
  })
})
