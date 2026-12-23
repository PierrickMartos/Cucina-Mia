// @vitest-environment node
import { execFileSync } from "child_process"
import { readFileSync } from "fs"
import { localizeRecipeSummary } from "@/lib/localize"
import type { RecipeSummary } from "@/types/recipe"

const read = (file: string) => JSON.parse(readFileSync(`public/data/${file}`, "utf8")) as RecipeSummary[]
const texts = (recipe: RecipeSummary, lang: string) => ({ ...localizeRecipeSummary(recipe, lang), translations: undefined })

describe("one light index per language", () => {
  beforeAll(() => {
    execFileSync("node", ["scripts/build-search-index.mjs"])
  })

  it.each(["fr", "en", "it"])("%s: shows the same recipes in the same order as the full index", (lang) => {
    const light = read(`recipes-index/${lang}.json`)
    expect(light.map((recipe) => texts(recipe, lang))).toEqual(read("recipes/index.json").map((recipe) => texts(recipe, lang)))
  })

  it.each([["fr", []], ["en", ["en"]], ["it", ["it"]]])("%s: leaves out the other languages", (lang, kept) => {
    const languages = read(`recipes-index/${lang}.json`).flatMap((recipe) => Object.keys(recipe.translations ?? {}))
    expect([...new Set(languages)]).toEqual(kept)
  })
})
