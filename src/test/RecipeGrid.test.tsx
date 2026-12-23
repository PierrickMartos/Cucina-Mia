import { render, screen, waitFor } from "@testing-library/react"
import { flushSync } from "react-dom"
import { createRoot, type Root } from "react-dom/client"
import { MemoryRouter } from "react-router-dom"
import { afterEach, beforeEach, describe, it, expect } from "vitest"
import { RecipeGrid } from "@/components/RecipeGrid"
import type { RecipeSummary } from "@/types/recipe"

const mockRecipes: RecipeSummary[] = [
  {
    slug: "pasta-carbonara",
    title: "Pasta alla Carbonara",
    description: "La vera carbonara romana.",
    images: { cover: "images/recipes/pasta-carbonara/cover.svg", web: "images/recipes/pasta-carbonara/cover.svg" },
    prepTime: 10,
    cookTime: 15,
    servings: 4,
    difficulty: "Medio",
    category: "Antipasti",
    tags: ["pasta"],
  },
  {
    slug: "tiramisu",
    title: "Tiramisù Classico",
    description: "Il dolce più amato.",
    images: { cover: "images/recipes/tiramisu/cover.svg", web: "images/recipes/tiramisu/cover.svg" },
    prepTime: 30,
    cookTime: 0,
    servings: 8,
    difficulty: "Facile",
    category: "Dolci",
    tags: ["dolce"],
  },
]

function renderGrid(props: Parameters<typeof RecipeGrid>[0]) {
  return render(
    <MemoryRouter>
      <RecipeGrid {...props} />
    </MemoryRouter>
  )
}

describe("RecipeGrid", () => {
  it("shows skeletons while loading", () => {
    const { container } = renderGrid({ recipes: [], loading: true })
    // Three skeleton placeholders rendered
    const skeletons = container.querySelectorAll(".animate-pulse")
    expect(skeletons.length).toBeGreaterThanOrEqual(3)
  })

  it("shows empty state when no recipes", () => {
    renderGrid({ recipes: [] })
    expect(screen.getByText("Mamma mia, the pot is empty!")).toBeInTheDocument()
  })

  it("renders a card per recipe", () => {
    renderGrid({ recipes: mockRecipes })
    expect(screen.getByText("Pasta alla Carbonara")).toBeInTheDocument()
    expect(screen.getByText("Tiramisù Classico")).toBeInTheDocument()
  })

  it("links each card to its recipe detail page", () => {
    renderGrid({ recipes: mockRecipes })
    const carbonaraLink = screen.getByText("Pasta alla Carbonara").closest("a")
    expect(carbonaraLink).toHaveAttribute("href", "/recipe/pasta-carbonara")
    const tiramisuLink = screen.getByText("Tiramisù Classico").closest("a")
    expect(tiramisuLink).toHaveAttribute("href", "/recipe/tiramisu")
  })
})

// Rendered without act(), which would hide the first commit by running all the background work
describe("RecipeGrid with a long list", () => {
  const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  const longList: RecipeSummary[] = Array.from({ length: 100 }, (_, i) => ({ ...mockRecipes[0], slug: `recipe-${i}`, title: `Recipe ${i}` }))
  let host: HTMLElement
  let root: Root

  beforeEach(() => {
    environment.IS_REACT_ACT_ENVIRONMENT = false
    host = document.body.appendChild(document.createElement("div"))
    root = createRoot(host)
  })
  afterEach(() => {
    flushSync(() => root.unmount())
    host.remove()
    environment.IS_REACT_ACT_ENVIRONMENT = true
  })

  const show = (recipes: RecipeSummary[]) =>
    flushSync(() => root.render(<MemoryRouter><RecipeGrid recipes={recipes} /></MemoryRouter>))
  const titles = () => [...host.querySelectorAll("h3")].map((h) => h.textContent)
  const titlesOf = (recipes: RecipeSummary[]) => recipes.map((r) => r.title)

  it("shows the first screen of cards at once, then all the others", async () => {
    show(longList)
    const first = titles()
    expect(first.length).toBeGreaterThanOrEqual(24)
    expect(first.length).toBeLessThan(longList.length)
    expect(first).toEqual(titlesOf(longList).slice(0, first.length))
    await waitFor(() => expect(titles()).toEqual(titlesOf(longList)))
  })

  it("shows the new first cards at once when the order changes, and ends with the full list in order", async () => {
    show(longList)
    await waitFor(() => expect(titles()).toHaveLength(longList.length))
    const reversed = [...longList].reverse()
    show(reversed)
    expect(titles().length).toBeGreaterThanOrEqual(24)
    expect(titles()).toEqual(titlesOf(reversed).slice(0, titles().length))
    await waitFor(() => expect(titles()).toEqual(titlesOf(reversed)))
  })

  it("restarts from the new order when it changes before all the cards are there", async () => {
    show(longList)
    const reversed = [...longList].reverse()
    show(reversed)
    expect(titles()).toEqual(titlesOf(reversed).slice(0, titles().length))
    await waitFor(() => expect(titles()).toEqual(titlesOf(reversed)))
  })

  it("never keeps cards of the previous list when a shorter one replaces it", async () => {
    show(longList)
    const shorter = longList.slice(40, 70)
    show(shorter)
    expect(titles()).toEqual(titlesOf(shorter).slice(0, titles().length))
    await waitFor(() => expect(titles()).toEqual(titlesOf(shorter)))
    show(longList.slice(5, 8))
    expect(titles()).toEqual(["Recipe 5", "Recipe 6", "Recipe 7"])
  })
})
