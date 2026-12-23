#!/usr/bin/env node
// Builds the static search assets served from public/data/search/, and one light recipe index per
// language in public/data/recipes-index/ (index.json without the other languages' texts).
//
//   node scripts/build-search-index.mjs               -> documents.json (lexical extras: ingredients) + light indexes
//   node scripts/build-search-index.mjs --embeddings  -> embeddings.json (semantic vectors)
//
// All files are generated (git-ignored). All but embeddings.json are rebuilt before every dev/build.
// embeddings.json needs to download the embedding model from Hugging Face, so it is built in CI
// while the site builds. Only the recipes that changed are embedded (see embeddings-cache.mjs).
// The app degrades gracefully to lexical-only search when it is missing.

import { readdir, readFile, writeFile, mkdir } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { embedWithCache } from "./embeddings-cache.mjs"

// Keep in sync with src/lib/search/semantic.ts (the browser embeds queries with the same model).
const MODEL_ID = "Xenova/multilingual-e5-small"
const MODEL_DTYPE = "q8"
const EMBEDDING_DIM = 384
const BASE_LANG = "fr"
const LANGS = ["fr", "en", "it"]

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const recipesDir = path.join(root, "public/data/recipes")
const outDir = path.join(root, "public/data/search")
const lightIndexDir = path.join(root, "public/data/recipes-index")
// One file per model: the vectors of two models cannot be compared
const embeddingsCacheFile = path.join(root, ".cache/embeddings", `${path.basename(MODEL_ID)}-${MODEL_DTYPE}.json`)
const localesDir = path.join(root, "src/i18n/locales")

function cleanIngredient(item) {
  return item
    .replace(/\([^)]*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

function localized(recipe, lang) {
  const t = lang === BASE_LANG ? {} : recipe.translations?.[lang] ?? {}
  return {
    title: t.title ?? recipe.title,
    description: t.description ?? recipe.description,
    tags: t.tags ?? recipe.tags,
    ingredients: (t.ingredients ?? recipe.ingredients ?? []).flatMap((g) => g.items).map(cleanIngredient),
  }
}

async function loadRecipes() {
  const files = (await readdir(recipesDir)).filter((f) => f.endsWith(".json") && f !== "index.json").sort()
  return Promise.all(files.map(async (f) => JSON.parse(await readFile(path.join(recipesDir, f), "utf8"))))
}

async function loadCategoryLabels() {
  const labels = {}
  for (const lang of LANGS) {
    const locale = JSON.parse(await readFile(path.join(localesDir, `${lang}.json`), "utf8"))
    labels[lang] = locale.categories ?? {}
  }
  return labels
}

function buildDocuments(recipes) {
  return recipes.map((recipe) => ({
    slug: recipe.slug,
    ingredients: Object.fromEntries(LANGS.map((lang) => [lang, localized(recipe, lang).ingredients.join(" · ")])),
  }))
}

// Keeps the order of index.json: the recipe of the day depends on it
function lightIndex(index, lang) {
  return index.map(({ translations, ...recipe }) => {
    const own = lang === BASE_LANG ? undefined : translations?.[lang]
    return own ? { ...recipe, translations: { [lang]: own } } : recipe
  })
}

async function writeLightIndexes() {
  const index = JSON.parse(await readFile(path.join(recipesDir, "index.json"), "utf8"))
  await mkdir(lightIndexDir, { recursive: true })
  for (const lang of LANGS) {
    await writeFile(path.join(lightIndexDir, `${lang}.json`), JSON.stringify(lightIndex(index, lang)))
  }
  console.log(`recipes-index: ${LANGS.join(", ")} (${index.length} recipes)`)
}

function passageText(recipe, lang, categoryLabels) {
  const r = localized(recipe, lang)
  const category = categoryLabels[lang]?.[recipe.category] ?? recipe.category
  return [
    `passage: ${r.title}.`,
    r.description,
    `${category}.`,
    r.tags.map((tag) => tag.replace(/-/g, " ")).join(", ") + ".",
    r.ingredients.join(", ") + ".",
  ].join(" ")
}

// Normalised vectors are stored as int8 with a per-vector scale, base64 encoded (~4x smaller than JSON floats).
function quantize(vector) {
  let max = 0
  for (const v of vector) max = Math.max(max, Math.abs(v))
  const scale = max / 127 || 1
  const bytes = new Int8Array(vector.length)
  for (let i = 0; i < vector.length; i++) bytes[i] = Math.round(vector[i] / scale)
  return { s: Number(scale.toPrecision(6)), v: Buffer.from(bytes.buffer).toString("base64") }
}

async function loadModel() {
  const { pipeline, env } = await import("@huggingface/transformers")
  env.cacheDir = path.join(root, ".cache/transformers")
  const extractor = await pipeline("feature-extraction", MODEL_ID, { dtype: MODEL_DTYPE })
  return async (texts) => (await extractor(texts, { pooling: "mean", normalize: true })).tolist().map(quantize)
}

async function buildEmbeddings(recipes) {
  const categoryLabels = await loadCategoryLabels()
  const texts = Object.fromEntries(recipes.map((recipe) => [recipe.slug, LANGS.map((lang) => passageText(recipe, lang, categoryLabels))]))

  const cached = await readFile(embeddingsCacheFile, "utf8").then(JSON.parse, () => ({}))
  const { vectors, cache } = await embedWithCache(texts, cached, loadModel)
  await mkdir(path.dirname(embeddingsCacheFile), { recursive: true })
  await writeFile(embeddingsCacheFile, JSON.stringify(cache))

  const reused = Object.keys(cache).filter((key) => key in cached).length
  console.log(`search: embeddings.json (${recipes.length} recipes × ${LANGS.length} langs, ${reused} reused)`)
  return { model: MODEL_ID, dtype: MODEL_DTYPE, dim: EMBEDDING_DIM, vectors }
}

async function main() {
  const recipes = await loadRecipes()
  await mkdir(outDir, { recursive: true })

  if (process.argv.includes("--embeddings")) {
    await writeFile(path.join(outDir, "embeddings.json"), JSON.stringify(await buildEmbeddings(recipes)))
    return
  }
  await writeFile(path.join(outDir, "documents.json"), JSON.stringify(buildDocuments(recipes)))
  console.log(`search: documents.json (${recipes.length} recipes)`)
  await writeLightIndexes()
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
