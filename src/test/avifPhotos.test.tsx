import { render } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { RecipeGrid } from "@/components/RecipeGrid"
import { RecipeOfTheDay } from "@/components/RecipeOfTheDay"
import type { RecipeSummary } from "@/types/recipe"

const recipe: RecipeSummary = {
  slug: "cake",
  title: "Cake",
  description: "Lemon cake",
  images: { cover: "images/recipes/cake/cover.webp", web: "images/recipes/cake/web.webp" },
  prepTime: 10,
  cookTime: 15,
  servings: 4,
  difficulty: "Facile",
  category: "Dolci",
  tags: [],
}
const DIR = `${import.meta.env.BASE_URL}images/recipes/cake`

/** What the browser can choose from, in its order of preference. */
function offered(page: React.ReactNode) {
  const { container } = render(<MemoryRouter>{page}</MemoryRouter>)
  const image = container.querySelector(`img[src^="${DIR}"]`)!
  const sources = [...(image.closest("picture")?.querySelectorAll("source") ?? [])]
  return [
    ...sources.map((source) => [source.media, source.type, source.getAttribute("srcset")].filter(Boolean).join(" ")),
    image.getAttribute("src"),
  ]
}

afterEach(() => vi.unstubAllEnvs())

describe("photos in a build with AVIF copies", () => {
  it("a recipe card offers the AVIF, then the WebP", () => {
    vi.stubEnv("VITE_WEBP_ONLY", "")
    expect(offered(<RecipeGrid recipes={[recipe]} />)).toEqual([`image/avif ${DIR}/web.avif`, `${DIR}/web.webp`])
  })

  it("the recipe of the day offers the AVIF of each size before its WebP", () => {
    vi.stubEnv("VITE_WEBP_ONLY", "")
    expect(offered(<RecipeOfTheDay recipes={[recipe]} />)).toEqual([
      `(min-width: 640px) image/avif ${DIR}/cover.avif`,
      `(min-width: 640px) ${DIR}/cover.webp`,
      `image/avif ${DIR}/web.avif`,
      `${DIR}/web.webp`,
    ])
  })

  it("a photo that did not gain from AVIF offers only its WebP", () => {
    vi.stubEnv("VITE_WEBP_ONLY", "images/recipes/pie/web.webp images/recipes/cake/web.webp")
    expect(offered(<RecipeGrid recipes={[recipe]} />)).toEqual([`${DIR}/web.webp`])
  })
})

describe("photos without AVIF copies", () => {
  it("only the WebP is offered", () => {
    expect(offered(<RecipeGrid recipes={[recipe]} />)).toEqual([`${DIR}/web.webp`])
    expect(offered(<RecipeOfTheDay recipes={[recipe]} />)).toEqual([`(min-width: 640px) ${DIR}/cover.webp`, `${DIR}/web.webp`])
  })
})
