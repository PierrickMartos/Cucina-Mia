import path from "path"
import { readFileSync } from "fs"
import type { Plugin } from "vite"

interface IndexRecipe {
  slug: string
  images: { cover: string; web: string }
}

/**
 * Puts the slugs in the script of index.html, in the order of index.json: the script finds the recipe
 * of the day with them and preloads its photo. A recipe whose photos have other names leaves a blank.
 */
export function insertRecipeOrder(html: string, recipes: IndexRecipe[]): string {
  const slugs = recipes.map(({ slug, images }) => {
    const dir = `images/recipes/${slug}`
    return images.cover === `${dir}/cover.webp` && images.web === `${dir}/web.webp` ? slug : ""
  })
  return html.replace("%RECIPE_ORDER%", slugs.join(" "))
}

export function recipeOrder(): Plugin {
  let indexFile = ""
  return {
    name: "recipe-order",
    configResolved(config) {
      indexFile = path.join(config.publicDir, "data/recipes/index.json")
    },
    transformIndexHtml: (html) => insertRecipeOrder(html, JSON.parse(readFileSync(indexFile, "utf8"))),
  }
}
