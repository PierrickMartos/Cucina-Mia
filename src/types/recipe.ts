export interface RecipeTranslation {
  title?: string
  description?: string
  tags?: string[]
  ingredients?: { group?: string; items: string[] }[]
  steps?: { text: string; image?: string }[]
  tips?: string[]
  history?: string
}

export interface RecipeStep {
  text: string
  image?: string
  /** Durations in minutes (decimals allowed, e.g. 0.5 = 30 s), one timer button each. Base steps only. */
  timers?: number[]
}

export interface ImageCredit {
  author?: string
  url?: string
}

export interface RecipeImages {
  cover: string
  web: string
}

export type RecipeOrigin = "none" | "pierrick" | "amelie" | "amelie-mom" | "pierrick-grandma" | "amelie-grandpa" | "amelie-grandma"

export interface RecipeSummary {
  slug: string
  title: string
  description: string
  images: RecipeImages
  imageCredit?: ImageCredit
  prepTime: number
  cookTime: number
  servings: number
  difficulty: "Facile" | "Medio" | "Difficile"
  category: string
  tags: string[]
  origin?: RecipeOrigin
  stepCount?: number
  ingredientCount?: number
  translations?: { [lang: string]: Pick<RecipeTranslation, "title" | "description" | "tags"> }
}

export interface RecipeOriginalSource {
  type: "pdf" | "image" | "text" | "url"
  data: string
}

export interface RecipeDetail extends RecipeSummary {
  /** Total waiting time in minutes (marinating, chilling, rising…), not counted in prepTime or cookTime. */
  restTime?: number
  ingredients: { group?: string; items: string[] }[]
  steps: RecipeStep[]
  tips?: string[]
  history?: string
  source?: string
  originalSource?: RecipeOriginalSource
  /** Slugs of 3 to 4 similar recipes, shown at the end of the recipe page. */
  related?: string[]
  translations?: { [lang: string]: RecipeTranslation }
}
