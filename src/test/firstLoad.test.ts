import { readFileSync } from "fs"
import { createInstance } from "i18next"
import LanguageDetector from "i18next-browser-languagedetector"
import { insertWebpOnly } from "../../scripts/vite-plugin-avif.ts"
import { insertRecipeOrder } from "../../scripts/vite-plugin-recipe-order.ts"
import { insertPageChunks } from "../../scripts/vite-plugin-page-chunks.ts"
import { LANG_STORAGE_KEY, toLanguage } from "@/i18n/languages"
import { recipeOfTheDay } from "@/lib/recipeOfTheDay"
import type { RecipeSummary } from "@/types/recipe"

const recipes = JSON.parse(readFileSync("public/data/recipes/index.json", "utf8")) as RecipeSummary[]
const chunks = { recipes: ["assets/RecipesPage-1.js", "assets/shared-1.js"], about: ["assets/AboutPage-1.js"] }
const page = insertPageChunks(insertRecipeOrder(readFileSync("index.html", "utf8"), recipes), chunks).replaceAll("%BASE_URL%", "/")

const scripts = () => [...document.head.querySelectorAll("link[rel=modulepreload]")].map((link) => link.getAttribute("href")!.slice(1))

/** Runs the script of index.html and returns the files it asks for. `webpOnly`: see insertWebpOnly(). */
async function requested(hash: string, { wide = false, webpOnly }: { wide?: boolean; webpOnly?: string[] } = {}) {
  const script = /<script>([\s\S]*?)<\/script>/.exec(insertWebpOnly(page, webpOnly))![1]
  document.head.innerHTML = ""
  window.location.hash = hash
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(min-width: 640px)" && wide }))
  vi.stubGlobal("fetch", async (url: string) => new Response(url.includes("recipes-index") ? "[]" : readFileSync(`public${url}`, "utf8")))
  new Function(script)()
  const data = Object.keys(window.earlyData!)
  await Promise.all(Object.values(window.earlyData!))
  await new Promise((resolve) => setImmediate(resolve))
  return [...data, ...scripts(), ...[...document.head.querySelectorAll("link[rel=preload]")].map((link) => link.getAttribute("href")!.slice(1))]
}

function visitor(languages: string[], chosen?: string) {
  localStorage.clear()
  if (chosen) localStorage.setItem(LANG_STORAGE_KEY, chosen)
  vi.spyOn(navigator, "languages", "get").mockReturnValue(languages)
}

beforeEach(() => visitor(["fr-FR"]))
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  delete window.earlyData
})

describe("files requested before the app starts", () => {
  it.each([
    [["en-US", "fr"], undefined],
    [["it"], undefined],
    [["de-DE", "en"], undefined],
    [["fr-FR"], "it"],
    [["it"], "en-GB"],
  ])("browser %j with the choice %s: the index of the language that the app uses", async (languages, chosen) => {
    visitor(languages, chosen)
    const files = await requested("#/recipes")
    const app = createInstance().use(LanguageDetector)
    await app.init({ fallbackLng: "fr", resources: { fr: {}, en: {}, it: {} }, detection: { order: ["localStorage", "navigator"], lookupLocalStorage: LANG_STORAGE_KEY } })
    expect(files).toEqual([`data/recipes-index/${toLanguage(app.language)}.json`, ...chunks.recipes])
  })

  it("home page: the photo of the recipe of the day, in the size that the page shows", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    let photos = 0
    for (let day = 1; day <= 365; day++) {
      vi.setSystemTime(new Date(2027, 0, day, 12))
      const { images } = recipeOfTheDay(recipes)!
      const [, small] = await requested("")
      const [, large] = await requested("#/", { wide: true })
      if (!small) continue
      photos++
      expect([small, large]).toEqual([images.web, images.cover])
    }
    expect(photos).toBeGreaterThan(350)
  })

  it("home page with a search: no photo", async () => {
    expect(await requested("#/?q=tarte")).toEqual(["data/recipes-index/fr.json"])
  })

  it("recipe link: its data and its cover photo", async () => {
    expect(await requested("#/recipe/pasta-carbonara")).toEqual(["data/recipes/pasta-carbonara.json", "images/recipes/pasta-carbonara/cover.webp"])
  })

  it("recipe link in a build with AVIF: only the AVIF cover, and only for a browser that can show it", async () => {
    const files = await requested("#/recipe/pasta-carbonara", { webpOnly: ["images/recipes/tiramisu/cover.webp"] })
    expect(files).toEqual(["data/recipes/pasta-carbonara.json", "images/recipes/pasta-carbonara/cover.avif"])
    expect(document.head.querySelector("link[rel=preload]")).toHaveAttribute("type", "image/avif")
  })

  it("recipe link in a build with AVIF, for a photo that has no AVIF copy: its WebP", async () => {
    const files = await requested("#/recipe/pasta-carbonara", { webpOnly: ["images/recipes/pasta-carbonara/cover.webp"] })
    expect(files).toEqual(["data/recipes/pasta-carbonara.json", "images/recipes/pasta-carbonara/cover.webp"])
    expect(document.head.querySelector("link[rel=preload]")).not.toHaveAttribute("type")
  })

  it("page with its own scripts: those scripts", async () => {
    expect(await requested("#/recipes?sort=alpha")).toEqual(["data/recipes-index/fr.json", ...chunks.recipes])
    expect(await requested("#/about")).toEqual(chunks.about)
  })

  it("unknown page: nothing", async () => {
    expect(await requested("#/constructor")).toEqual([])
  })
})
