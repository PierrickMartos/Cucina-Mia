import { act, cleanup, renderHook, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { RecipeSummary } from "@/types/recipe"
import { pendingPhoto } from "./helpers/pendingPhoto"

function recipe(slug: string, title: string, tags: string[]): RecipeSummary {
  return {
    slug, title, tags, description: "", category: "plat", difficulty: "Facile",
    prepTime: 10, cookTime: 10, servings: 4, images: { web: "" },
  } as unknown as RecipeSummary
}

const recipes = [
  recipe("omelette", "Omelette", ["rapide"]),
  recipe("poulet-au-curry", "Poulet au curry", ["indien"]),
  recipe("pasta-carbonara", "Pasta Carbonara", ["italien"]),
]
const documents = [{ slug: "omelette", ingredients: { fr: "3 courgettes · 6 oeufs" } }]

let sendDocuments: () => void
let idle: (() => void)[]

/** Runs the callbacks waiting for an idle moment now, not the ones they schedule. */
function runIdle() {
  act(() => idle.splice(0).forEach((callback) => callback()))
}

describe("useRecipeSearch", () => {
  let useRecipeSearch: typeof import("@/hooks/useRecipeSearch").useRecipeSearch

  beforeEach(async () => {
    idle = []
    vi.stubGlobal("requestIdleCallback", (callback: () => void) => idle.push(callback))
    vi.stubGlobal("cancelIdleCallback", (id: number) => { idle[id - 1] = () => {} })
    vi.stubGlobal("fetch", () => new Promise((resolve) => {
      sendDocuments = () => resolve({ ok: true, json: async () => documents })
    }))
    // The index and the ingredients live for the whole session: each test needs a new session.
    vi.resetModules()
    ;({ useRecipeSearch } = await import("@/hooks/useRecipeSearch"))
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  const open = (query = "") =>
    renderHook(({ query }) => useRecipeSearch(recipes, query).slugs, { initialProps: { query } })

  it("answers the first letter at once, before the browser was ever idle", () => {
    const page = open()
    page.rerender({ query: "c" })
    expect(page.result.current).toEqual(["pasta-carbonara", "poulet-au-curry"])
  })

  it("answers at once when the build is only partly done", () => {
    // Every look at the clock takes 100 ms, so an idle slice stops after one recipe.
    let now = 0
    vi.spyOn(performance, "now").mockImplementation(() => (now += 100))
    const page = open()
    runIdle()
    runIdle()
    page.rerender({ query: "carbonara" })
    expect(page.result.current).toEqual(["pasta-carbonara"])
    vi.restoreAllMocks()
  })

  it("refines the results when the ingredients arrive", async () => {
    const page = open("courgette")
    expect(page.result.current).toEqual([])
    sendDocuments()
    await waitFor(() => expect(page.result.current).toEqual(["omelette"]))
  })

  it("does not wait for the photos on screen once the user types", async () => {
    const photo = pendingPhoto()
    const page = open()
    page.rerender({ query: "courgette" })
    sendDocuments()
    await waitFor(() => expect(page.result.current).toEqual(["omelette"]))
    photo.remove()
  })

  it("searches the ingredients from the first render of the second page", async () => {
    const first = open("courgette")
    sendDocuments()
    await waitFor(() => expect(first.result.current).toEqual(["omelette"]))
    first.unmount()

    const rendered: (string[] | null)[] = []
    renderHook(() => rendered.push(useRecipeSearch(recipes, "courgette").slugs))
    expect(rendered[0]).toEqual(["omelette"])
  })
})
