import { useCallback, useEffect, useState, useSyncExternalStore } from "react"
import i18n from "i18next"
import { useTranslation } from "react-i18next"
import { toLanguage } from "@/i18n/languages"
import type { RecipeDetail, RecipeSummary } from "@/types/recipe"

const BASE = import.meta.env.BASE_URL

declare global {
  /** Requests that index.html started before the bundle: path to answer. */
  var earlyData: Record<string, Promise<Pick<Response, "ok" | "status" | "json">>> | undefined
}

const FULL_INDEX = "data/recipes/index.json"
const SEARCH_DOCUMENTS = "data/search/documents.json"
const lightIndex = (lang: string | undefined) => `data/recipes-index/${toLanguage(lang)}.json`
const detail = (slug: string) => `data/recipes/${slug}.json`

interface Entry {
  promise: Promise<unknown>
  /** Undefined until the first answer. */
  value?: unknown
  read: (init?: RequestInit) => Promise<unknown>
}

// In-memory cache shared by all pages: each file is fetched once per session, and again when
// the service worker finds a new version. Failed requests are evicted so a retry refetches.
const entries = new Map<string, Entry>()
// Files that changed before a page asked for them
const changedEarly = new Set<string>()
// The index on screen stays there while the one of a new language loads
let lastIndex: RecipeSummary[] | undefined
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function setValue(path: string, entry: Entry, value: unknown) {
  // The cache was cleared meanwhile
  if (entries.get(path) !== entry) return
  entry.value = value
  entry.promise = Promise.resolve(value)
  if (path === FULL_INDEX || path.startsWith("data/recipes-index/")) lastIndex = value as RecipeSummary[]
  listeners.forEach((listener) => listener())
}

function load<T>(path: string, read: (init?: RequestInit) => Promise<T>): Promise<T> {
  const known = entries.get(path)
  if (known) return known.promise as Promise<T>
  const entry: Entry = { read, promise: Promise.resolve() }
  entries.set(path, entry)
  const promise = read().then(
    (value) => {
      // An update can answer before the first request
      if (entry.value === undefined) setValue(path, entry, value)
      if (changedEarly.delete(path)) void refresh(path)
      return entry.value as T
    },
    (error) => {
      if (entries.get(path) === entry) entries.delete(path)
      throw error
    }
  )
  entry.promise = promise
  return promise
}

async function refresh(path: string) {
  const entry = entries.get(path)
  if (!entry) return
  try {
    // The worker just stored the new copy: "force-cache" tells it not to check the network again
    setValue(path, entry, await entry.read({ cache: "force-cache" }))
  } catch { /* Keep the data on screen */ }
}

// The worker answers from its cache, then sends this message when the server has another version
navigator.serviceWorker?.addEventListener("message", ({ data }: MessageEvent) => {
  if (data?.type !== "data-changed") return
  const { path, missing } = data as { path: string; missing?: boolean }
  const entry = entries.get(path)
  if (missing) {
    // Only a recipe page can say that its file is gone
    if (entry && path !== FULL_INDEX && path.startsWith("data/recipes/")) setValue(path, entry, null)
  } else if (entry) void refresh(path)
  else changedEarly.add(path)
})

function request(path: string, init?: RequestInit) {
  const early = globalThis.earlyData?.[path]
  if (!early) return fetch(`${BASE}${path}`, init)
  delete globalThis.earlyData![path]
  return early
}

async function fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await request(path, init)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json() as Promise<T>
}

/** Recipes with the texts of every language, for the search. */
export function loadFullRecipeIndex(): Promise<RecipeSummary[]> {
  return load(FULL_INDEX, (init) => fetchJson<RecipeSummary[]>(FULL_INDEX, { priority: "low", ...init }))
}

/** Recipes with the texts of the current language (and the French ones, used when a translation is missing). */
export function loadRecipeIndex(): Promise<RecipeSummary[]> {
  if (cachedValue(FULL_INDEX)) return loadFullRecipeIndex()
  return loadLightIndex(lightIndex(i18n.language))
}

function loadLightIndex(path: string) {
  // Offline after a language change, only the full index may be there
  return load(path, (init) => fetchJson<RecipeSummary[]>(path, init).catch(() => fetchJson<RecipeSummary[]>(FULL_INDEX, init)))
}

/** Resolves to null when the recipe does not exist. */
export function loadRecipe(slug: string): Promise<RecipeDetail | null> {
  return load(detail(slug), async (init) => {
    const res = await request(detail(slug), init)
    return res.ok ? (res.json() as Promise<RecipeDetail>) : null
  })
}

/**
 * Generated per-recipe extras (ingredient lines in every language, see scripts/build-search-index.mjs),
 * shared by the search and the "what can I make with…" page. Failed requests are evicted so a retry refetches.
 */
export function loadSearchDocuments(): Promise<unknown> {
  return load(SEARCH_DOCUMENTS, (init) => fetchJson<unknown>(SEARCH_DOCUMENTS, init))
}

/** Warms the cache ahead of a likely navigation (hover, focus, touch). Errors are ignored. */
export function prefetchRecipe(slug: string) {
  loadRecipe(slug).catch(() => {})
}

/** True while a page waits for its recipes. */
export function pageDataPending() {
  return [...entries].some(([path, { value }]) => value === undefined && path !== FULL_INDEX && path !== SEARCH_DOCUMENTS)
}

export function clearRecipeCache() {
  entries.clear()
  changedEarly.clear()
  lastIndex = undefined
}

function cachedValue<T>(path: string): T | undefined {
  return entries.get(path)?.value as T | undefined
}

interface Resource<T> {
  data: T | undefined
  loading: boolean
  error: boolean
  retry: () => void
}

function useResource<T>(key: string | undefined, cached: () => T | undefined, load: () => Promise<T>): Resource<T> {
  const data = useSyncExternalStore(subscribe, cached)
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState<{ key: string; attempt: number } | null>(null)

  useEffect(() => {
    if (key === undefined) return
    let cancelled = false
    load().catch(() => { if (!cancelled) setFailed({ key, attempt }) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt])

  const retry = useCallback(() => setAttempt((a) => a + 1), [])
  const error = data === undefined && failed?.key === key && failed?.attempt === attempt
  return { data, loading: key !== undefined && data === undefined && !error, error, retry }
}

const NO_RECIPES: RecipeSummary[] = []

export function useRecipeIndex() {
  const { i18n } = useTranslation()
  const path = lightIndex(i18n.language)
  const { data, ...rest } = useResource(
    path,
    () => cachedValue<RecipeSummary[]>(path) ?? cachedValue<RecipeSummary[]>(FULL_INDEX) ?? lastIndex,
    loadRecipeIndex
  )
  return { recipes: data ?? NO_RECIPES, ...rest }
}

/** The full index once it is there, loaded when `wanted`. */
export function useFullRecipeIndex(wanted: boolean): RecipeSummary[] | undefined {
  useEffect(() => {
    if (wanted) loadFullRecipeIndex().catch(() => { /* The light index is enough to search in one language */ })
  }, [wanted])
  return useSyncExternalStore(subscribe, () => cachedValue<RecipeSummary[]>(FULL_INDEX))
}

export function useRecipe(slug: string | undefined) {
  const { data, ...rest } = useResource(
    slug,
    () => (slug !== undefined ? cachedValue<RecipeDetail | null>(detail(slug)) : undefined),
    () => loadRecipe(slug!)
  )
  return { recipe: data ?? null, ...rest }
}

// Read the early data before the first render, which then shows it without a loading state
for (const path of Object.keys(globalThis.earlyData ?? {})) {
  const slug = /^data\/recipes\/(.+)\.json$/.exec(path)?.[1]
  const loaded: Promise<unknown> = slug ? loadRecipe(slug) : loadLightIndex(path)
  loaded.catch(() => { /* The page asks again and shows the error */ })
}
