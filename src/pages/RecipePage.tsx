import { startTransition, useState, useEffect, useId, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react"
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react"
import { createPortal } from "react-dom"
import { useParams, Link, useNavigate } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { ArrowLeft, Clock, CookingPot, ChefHat, Hourglass, UtensilsCrossed, Printer, Share2, Check, Volume2, VolumeX, BookOpen, Maximize2, ChevronUp } from "lucide-react"
import { Skeleton } from "@/components/ui/skeleton"
import { ServingsSelect } from "@/components/ServingsSelect"
import { localizeRecipeDetail } from "@/lib/localize"
import { useRecipe } from "@/lib/recipeData"
import { scaleIngredient } from "@/lib/scaleIngredient"
import { StepTimerButtons } from "@/components/CookingTimers"
import { RelatedRecipes } from "@/components/RelatedRecipes"
import { IndicatorSlide } from "@/components/IndicatorSlide"
import { IngredientChecklist } from "@/components/IngredientChecklist"
import { useReducedMotion } from "@/hooks/useReducedMotion"
import { lazyPage } from "@/lib/lazyPage"
import { runInBackground } from "@/lib/background"
import { useWakeLock } from "@/hooks/useWakeLock"
import { toLanguage } from "@/i18n/languages"
import { sharePath } from "@/lib/sharePath"
import { FavoriteButton } from "@/components/FavoriteButton"
import { Photo } from "@/components/Photo"
import { LoadError } from "@/components/LoadError"
import { markViewed } from "@/lib/savedRecipes"

const BASE = import.meta.env.BASE_URL

// Not needed before a tap: loaded in the background, or by the tap itself
const cookingModeChunk = lazyPage(() => import("@/components/CookingMode").then((m) => m.CookingMode))
const ingredientsSheetChunk = lazyPage(() => import("@/components/IngredientsSheet").then((m) => m.IngredientsSheet))

// Upward travel (px) for a press on the ingredients handle to count as a pull
const PULL_MIN = 20

/** Calls `open` when the pointer is released further up. */
function watchPullUp({ clientY: start, isPrimary, button }: ReactPointerEvent, open: () => void) {
  if (!isPrimary || button !== 0) return
  const stop = new AbortController()
  window.addEventListener("pointerup", (e) => { stop.abort(); if (e.clientY - start < -PULL_MIN) open() }, { signal: stop.signal })
  window.addEventListener("pointercancel", () => stop.abort(), { signal: stop.signal })
}

// Part of the Layout, which can mount in the same render as this page: read again once it is in the document
const headerSlotElement = () => document.getElementById("header-left-slot")
const neverChanges = () => () => {}

type Tab = "ingredients" | "instructions"

function toIsoDuration(minutes: number) {
  return `PT${minutes}M`
}

// Share and print: round icon buttons on phones, labelled pills from `sm` (same shape as the favourite pill)
const SECONDARY_ACTION =
  "items-center justify-center gap-2 rounded-full border border-border h-11 w-11 sm:h-10 sm:w-auto sm:px-4 text-xs font-semibold uppercase tracking-widest text-muted-foreground hover:text-primary hover:border-primary/40 transition-colors cursor-pointer print:hidden"

export function RecipePage() {
  const { slug } = useParams<{ slug: string }>()
  const navigate = useNavigate()
  const { t, i18n } = useTranslation()
  const reduceMotion = useReducedMotion()
  const { recipe: rawRecipe, loading, error, retry } = useRecipe(slug)
  const recipe = useMemo(() => (rawRecipe ? localizeRecipeDetail(rawRecipe, i18n.language) : null), [rawRecipe, i18n.language])
  const headerSlot = useSyncExternalStore(neverChanges, headerSlotElement)
  const [activeTab, setActiveTab] = useState<Tab>("ingredients")
  const storageKey = `cucina-mia:checks:${slug}`
  const [checkedIngredients, setCheckedIngredients] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem(`cucina-mia:checks:${slug}`) ?? '{}')
    } catch { return {} }
  })
  // Chosen servings, tied to the slug so another recipe starts back at its own servings
  const [servingsChoice, setServingsChoice] = useState<{ slug?: string; value: number } | null>(null)
  const [headerBackVisible, setHeaderBackVisible] = useState(false)
  const [linkCopied, setLinkCopied] = useState(false)
  const linkCopiedTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [currentStep, setCurrentStep] = useState(0)
  const [speakingStep, setSpeakingStep] = useState<number | null>(null)
  const [cookingMode, setCookingMode] = useState(false)
  const cookingModeOpenerRef = useRef<HTMLElement | null>(null)
  // Recipe whose ingredients sheet is open: another recipe starts with it closed
  const [ingredientsSheetFor, setIngredientsSheetFor] = useState<string | null>(null)
  const ingredientsSheetOpen = !!slug && ingredientsSheetFor === slug && activeTab === "instructions"
  const closeIngredientsSheet = () => setIngredientsSheetFor(null)
  // Stays mounted after the first opening, to slide out when it closes
  const [ingredientsSheetMounted, setIngredientsSheetMounted] = useState(false)
  const openIngredientsSheet = () => {
    setIngredientsSheetFor(slug ?? null)
    setIngredientsSheetMounted(true)
  }
  const ingredientsTabId = useId()
  const instructionsTabId = useId()
  const ingredientsPanelId = useId()
  const instructionsPanelId = useId()
  const checkboxIdBase = useId()
  const ingredientsTabRef = useRef<HTMLButtonElement>(null)
  const instructionsTabRef = useRef<HTMLButtonElement>(null)

  const speakText = (text: string, stepIndex: number) => {
    if (!("speechSynthesis" in window)) return
    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = i18n.language
    utterance.onstart = () => setSpeakingStep(stepIndex)
    utterance.onend = () => setSpeakingStep(null)
    utterance.onerror = () => setSpeakingStep(null)
    window.speechSynthesis.speak(utterance)
  }

  const stopSpeaking = () => {
    window.speechSynthesis?.cancel()
    setSpeakingStep(null)
  }

  // Refs for each step, populated after recipe loads
  const stepRefs = useRef<(HTMLLIElement | null)[]>([])

  // The columns of large screens are hidden on phones, but printed: there, they wait until the recipe is on screen
  const [largeScreen] = useState(() => window.matchMedia?.("(min-width: 1024px)").matches ?? true)
  const [shownSlug, setShownSlug] = useState<string>()
  const showColumns = largeScreen || shownSlug === rawRecipe?.slug
  useEffect(() => startTransition(() => setShownSlug(rawRecipe?.slug)), [rawRecipe?.slug])

  const tabIndicatorRef = useRef<HTMLSpanElement>(null)
  const heroRef = useRef<HTMLImageElement>(null)
  const progressRef = useRef<HTMLDivElement>(null)
  const scrolledRef = useRef(false)
  const loadedSlug = rawRecipe?.slug

  // The photo scrolls at half speed and the bar at the top shows the progress in the page.
  // Written to the elements directly: a render per frame is too slow.
  // A layout effect: it listens before useScrollRestoration (in App) scrolls the page.
  useLayoutEffect(() => {
    const scrollEl = document.querySelector("main")
    if (!scrollEl) return
    const follow = () => {
      scrolledRef.current = true
      const { scrollTop, scrollHeight, clientHeight } = scrollEl
      const max = scrollHeight - clientHeight
      if (progressRef.current) progressRef.current.style.transform = `scaleX(${max > 0 ? Math.min(scrollTop / max, 1) : 0})`
      if (heroRef.current && !reduceMotion) heroRef.current.style.transform = scrollTop ? `translateY(${scrollTop * 0.5}px)` : ""
      setHeaderBackVisible(scrollTop > 80)
    }
    // The page can be scrolled before the recipe replaces the loading state
    if (scrolledRef.current) follow()
    scrollEl.addEventListener("scroll", follow, { passive: true })
    return () => scrollEl.removeEventListener("scroll", follow)
  }, [loadedSlug, reduceMotion])

  useEffect(() => runInBackground(() => {
    cookingModeChunk.preload().catch(() => {})
    ingredientsSheetChunk.preload().catch(() => {})
  }, 3000), [])

  useEffect(() => {
    if (!recipe) return
    const prevTitle = document.title
    const metaDesc = document.querySelector('meta[name="description"]')
    const prevDesc = metaDesc?.getAttribute('content') ?? ''
    document.title = `${recipe.title} · Cucina Mia`
    metaDesc?.setAttribute('content', recipe.description ?? `${recipe.title} · Cucina Mia`)
    return () => {
      document.title = prevTitle
      metaDesc?.setAttribute('content', prevDesc)
    }
  }, [recipe])

  useEffect(() => {
    if (!recipe) return
    const scriptId = "cucina-mia-recipe-jsonld"
    document.getElementById(scriptId)?.remove()
    const script = document.createElement("script")
    script.id = scriptId
    script.type = "application/ld+json"
    script.text = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Recipe",
      name: recipe.title,
      description: recipe.description,
      image: `${window.location.origin}${BASE}${recipe.images.cover}`,
      prepTime: toIsoDuration(recipe.prepTime),
      cookTime: toIsoDuration(recipe.cookTime),
      totalTime: toIsoDuration(recipe.prepTime + recipe.cookTime + (recipe.restTime ?? 0)),
      recipeYield: `${recipe.servings} ${t("recipe.servings")}`,
      recipeCategory: t(`categories.${recipe.category}`, recipe.category),
      recipeIngredient: recipe.ingredients.flatMap((group) => group.items),
      recipeInstructions: recipe.steps.map((step, index) => ({
        "@type": "HowToStep",
        position: index + 1,
        text: step.text,
      })),
    })
    document.head.appendChild(script)
    return () => {
      script.remove()
    }
  }, [recipe, t])

  // Remember the visit for the "recently viewed" row of the home page
  useEffect(() => {
    if (loadedSlug) markViewed(loadedSlug)
  }, [loadedSlug])

  // Stop speech on unmount
  useEffect(() => () => { window.speechSynthesis?.cancel() }, [])

  // Keep screen awake while reading a recipe
  useWakeLock()

  const shareRecipe = async () => {
    if (!recipe) return
    // Static page carrying the recipe's link preview (built by scripts/vite-plugin-share-pages.ts):
    // messaging apps never see the #/recipe/… part of the app URL. One per language, so the
    // preview matches the language the recipe is read in
    const url = new URL(`${BASE}${sharePath(recipe.slug, toLanguage(i18n.resolvedLanguage))}`, window.location.origin).href
    if (navigator.share) {
      try {
        await navigator.share({ title: recipe.title, text: recipe.description, url })
      } catch { /* Share dialog dismissed */ }
      return
    }
    try {
      await navigator.clipboard.writeText(url)
      setLinkCopied(true)
      if (linkCopiedTimeoutRef.current) clearTimeout(linkCopiedTimeoutRef.current)
      linkCopiedTimeoutRef.current = setTimeout(() => setLinkCopied(false), 2000)
    } catch { /* Clipboard not available */ }
  }

  useEffect(() => () => {
    if (linkCopiedTimeoutRef.current) clearTimeout(linkCopiedTimeoutRef.current)
  }, [])

  const toggleIngredient = (id: string) => {
    setCheckedIngredients(prev => {
      const next = { ...prev, [id]: !prev[id] }
      localStorage.setItem(storageKey, JSON.stringify(next))
      return next
    })
  }

  const resetChecks = () => {
    localStorage.removeItem(storageKey)
    setCheckedIngredients({})
  }

  const goToStep = (index: number) => {
    setCurrentStep(index)
    // Switch to instructions tab so the step is visible on mobile
    setActiveTab("instructions")
    // Scroll after a brief paint delay to allow tab content to render
    requestAnimationFrame(() => {
      const el = stepRefs.current[index]
      if (el) {
        el.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" })
      }
    })
  }

  const handleTabKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return
    event.preventDefault()
    setActiveTab((current) => {
      const next = current === "ingredients" ? "instructions" : "ingredients"
      requestAnimationFrame(() => {
        if (next === "ingredients") {
          ingredientsTabRef.current?.focus()
        } else {
          instructionsTabRef.current?.focus()
        }
      })
      return next
    })
  }

  const openCookingMode = (opener: HTMLElement) => {
    cookingModeOpenerRef.current = opener
    setCookingMode(true)
  }

  const closeCookingMode = () => {
    setCookingMode(false)
    // Back on the page, show the step the cook stopped at
    goToStep(currentStep)
    requestAnimationFrame(() => cookingModeOpenerRef.current?.focus())
  }

  // Arrow key navigation for step navigator (the cooking mode has its own)
  useEffect(() => {
    const total = recipe?.steps.length ?? 0
    if (!total || cookingMode) return
    const handleKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "ArrowRight") {
        setCurrentStep(prev => {
          const next = Math.min(prev + 1, total - 1)
          requestAnimationFrame(() => {
            const el = stepRefs.current[next]
            if (el) el.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" })
          })
          return next
        })
        setActiveTab("instructions")
      }
      if (e.key === "ArrowLeft") {
        setCurrentStep(prev => {
          const next = Math.max(prev - 1, 0)
          requestAnimationFrame(() => {
            const el = stepRefs.current[next]
            if (el) el.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" })
          })
          return next
        })
        setActiveTab("instructions")
      }
    }
    window.addEventListener("keydown", handleKey)
    return () => window.removeEventListener("keydown", handleKey)
  }, [recipe?.steps.length, reduceMotion, cookingMode])

  if (loading) {
    return (
      <div>
        <Skeleton className="aspect-[4/5] sm:aspect-[16/10] lg:aspect-auto lg:h-[50vh] w-full" />
        <div className="relative -mt-16 mx-4 bg-background rounded-[1.5rem] p-6 text-center">
          <Skeleton className="h-3 w-32 mx-auto mb-4 rounded-full" />
          <Skeleton className="h-8 w-48 mx-auto mb-6 rounded" />
          <div className="flex justify-center gap-8 mb-4">
            <Skeleton className="h-16 w-20 rounded" />
            <Skeleton className="h-16 w-20 rounded" />
          </div>
          <Skeleton className="h-12 w-full rounded-full mt-6" />
        </div>
        <div className="px-6 mt-6">
          <Skeleton className="h-64 w-full rounded-[1.5rem]" />
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <LoadError onRetry={retry} className="px-6" />
    )
  }

  if (!recipe) {
    return (
      <div className="px-6 py-12 text-center">
        <p className="text-lg text-muted-foreground mb-4 font-headline">
          {t("recipe.notFound")}
        </p>
        <Link
          to="/recipes"
          className="inline-flex items-center justify-center rounded-full bg-surface-high px-5 py-2.5 text-sm font-medium hover:bg-surface-container transition-colors"
        >
          {t("recipe.backToRecipes")}
        </Link>
      </div>
    )
  }

  const servings = servingsChoice && servingsChoice.slug === slug ? servingsChoice.value : recipe.servings
  const servingsFactor = servings / recipe.servings
  const setServings = (value: number) => setServingsChoice({ slug, value })
  const displayIngredient = (item: string) => scaleIngredient(item, servingsFactor, i18n.language)
  const ingredientCount = recipe.ingredients.reduce((n, group) => n + group.items.length, 0)
  const checkedCount = recipe.ingredients.reduce(
    (n, group, gi) => n + group.items.filter((_, ii) => checkedIngredients[`${gi}-${ii}`]).length,
    0
  )

  const scaledNote = (withReset: boolean) => servingsFactor !== 1 && (
    <p className="mb-5 text-xs text-muted-foreground">
      {t("recipe.scaledNote", { base: recipe.servings })}
      {withReset && (
        <>
          {" "}
          <button
            type="button"
            onClick={() => setServings(recipe.servings)}
            className="underline underline-offset-2 hover:text-foreground transition-colors cursor-pointer print:hidden"
          >
            {t("recipe.resetServings", { count: recipe.servings })}
          </button>
        </>
      )}
    </p>
  )

  const formatTime = (minutes: number) => {
    if (minutes >= 2880 && minutes % 1440 === 0) return t("recipe.days", { count: minutes / 1440 })
    if (minutes >= 60) {
      const hours = Math.floor(minutes / 60)
      const mins = minutes % 60
      return mins > 0 ? `${hours}h ${mins}min` : `${hours}h`
    }
    return `${minutes} min`
  }

  return (
    <div className="pb-8">
      {/* Scroll progress bar, fixed at top of viewport, portaled to body */}
      {!reduceMotion && createPortal(
        <div
          ref={progressRef}
          className="fixed top-[env(safe-area-inset-top)] left-0 right-0 h-1 bg-primary z-50 origin-left print:hidden"
          style={{ transform: "scaleX(0)" }}
        />,
        document.body
      )}

      {/* Back button, portaled into header when scrolled */}
      {headerSlot && createPortal(
        <button
          onClick={() => navigate(-1)}
          className={`cursor-pointer inline-flex items-center p-2 -m-2 text-sm text-muted-foreground hover:text-foreground transition-all duration-200 print:hidden ${
            headerBackVisible ? "opacity-100 translate-x-0" : "opacity-0 -translate-x-2 pointer-events-none"
          }`}
        >
          <ArrowLeft className="h-4 w-4 sm:mr-1" aria-hidden="true" />
          {/* Icon only on phones, where the label would run into the centred logo */}
          <span className="sr-only sm:not-sr-only">{t("recipe.back")}</span>
        </button>,
        headerSlot
      )}

      {/* Full-width Hero Image */}
      <div className="relative overflow-hidden aspect-[4/5] sm:aspect-[16/10] lg:aspect-auto lg:h-[50vh]">
        {/* Back button overlaid on image */}
        <button
          onClick={() => navigate(-1)}
          aria-label={t("recipe.back")}
          className={`cursor-pointer absolute top-4 left-4 z-10 inline-flex items-center justify-center h-10 w-10 rounded-full bg-black/30 backdrop-blur-sm text-white hover:bg-black/50 transition-all duration-200 print:hidden ${
            headerBackVisible ? "opacity-0 pointer-events-none" : "opacity-100"
          }`}
        >
          <ArrowLeft className="h-5 w-5" />
        </button>

        <Photo srcSet={`${BASE}${recipe.images.cover}`}>
          <img
            ref={heroRef}
            src={`${BASE}${recipe.images.cover}`}
            alt={recipe.title}
            fetchPriority="high"
            className="absolute inset-0 h-[115%] w-full object-cover object-center"
          />
        </Photo>
        {/* Bottom gradient fade */}
        <div className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-background to-transparent print:hidden" />

        {/* Image Credit */}
        {recipe.imageCredit && (recipe.imageCredit.author || recipe.imageCredit.url) && (
          <p className="absolute bottom-20 right-4 text-[12px] text-white/90">
            {recipe.imageCredit.url ? (
              <a href={recipe.imageCredit.url} target="_blank" rel="noopener noreferrer">
                {recipe.imageCredit.author || "Pixabay"}
              </a>
            ) : (
              recipe.imageCredit.author || "Pixabay"
            )}
          </p>
        )}
      </div>

      {/* Recipe Info Card, overlaps image, settles in on mount. Same width as the content below on large screens */}
      <div
        className={`relative -mt-16 mx-4 lg:mx-auto lg:max-w-4xl bg-background rounded-[1.5rem] pt-7 pb-6 px-6 sm:px-10 text-center shadow-lg ${reduceMotion ? "" : "recipe-card-enter"}`}
      >
        {/* Category & origin label */}
        <Link
          to={`/recipes?category=${encodeURIComponent(recipe.category)}`}
          className="text-xs uppercase tracking-[0.2em] text-primary font-semibold hover:underline underline-offset-4"
        >
          {t(`categories.${recipe.category}`, recipe.category)}
        </Link>
        {recipe.origin && recipe.origin !== "none" && (
          <Link
            to={`/recipes?origin=${encodeURIComponent(recipe.origin)}`}
            className="block text-xs uppercase tracking-[0.15em] text-muted-foreground mt-1 hover:text-primary transition-colors"
          >
            {t(`origins.${recipe.origin}`, recipe.origin)}
          </Link>
        )}

        {/* Title */}
        <h1 className="font-headline text-3xl sm:text-4xl font-bold tracking-[-0.02em] leading-tight mt-3 text-balance">
          {recipe.title}
        </h1>
        {recipe.description && (
          <p className="mt-3 mx-auto max-w-xl text-[15px] leading-relaxed text-muted-foreground text-pretty">
            {recipe.description}
          </p>
        )}

        {/* Time + Difficulty: the value first, it is what the cook looks for */}
        <dl className={`grid ${recipe.restTime ? "grid-cols-2 gap-y-4 sm:grid-cols-4" : "grid-cols-3"} divide-x divide-border border-y border-border mt-6 py-4`}>
          {[
            { Icon: Clock, label: t("recipe.prep"), value: formatTime(recipe.prepTime) },
            { Icon: CookingPot, label: t("recipe.cook"), value: formatTime(recipe.cookTime) },
            ...(recipe.restTime ? [{ Icon: Hourglass, label: t("recipe.rest"), value: formatTime(recipe.restTime) }] : []),
            { Icon: ChefHat, label: t("recipe.difficulty"), value: t(`difficulties.${recipe.difficulty}`, recipe.difficulty) },
          ].map(({ Icon, label, value }) => (
            <div key={label} className={`flex flex-col items-center px-1 ${recipe.restTime ? "max-sm:even:border-r-0" : ""}`}>
              {/* Shown as icon, value, label; the label stays first in the markup for screen readers */}
              <dt className="order-3 mt-0.5 text-xs text-muted-foreground">{label}</dt>
              <dd className="order-2 font-headline text-xl font-bold tracking-[-0.02em]">{value}</dd>
              <dd className="order-1 mb-1.5" aria-hidden="true"><Icon className="h-5 w-5 text-primary" /></dd>
            </div>
          ))}
        </dl>

        {/* Servings on the left, actions on the right; on phones the cooking mode button takes its own full-width row */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-4 mt-4">
          <div className="mr-auto">
            <ServingsSelect base={recipe.servings} value={servings} onChange={setServings} />
          </div>
          {recipe.steps.length > 0 && (
            <button
              type="button"
              onClick={(e) => openCookingMode(e.currentTarget)}
              className="order-last w-full sm:order-none sm:w-auto inline-flex items-center justify-center gap-2 rounded-full gradient-primary px-5 h-12 sm:h-10 text-sm sm:text-xs font-semibold uppercase tracking-widest text-primary-foreground cursor-pointer print:hidden"
            >
              <ChefHat className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              {t("cookingMode.start")}
            </button>
          )}
          <FavoriteButton t={t} slug={recipe.slug} title={recipe.title} variant="pill" className="print:hidden" />
          <button
            type="button"
            onClick={shareRecipe}
            className={`${SECONDARY_ACTION} inline-flex`}
            aria-label={t("recipe.shareRecipe")}
          >
            {linkCopied ? <Check className="h-4 w-4 sm:h-3.5 sm:w-3.5" /> : <Share2 className="h-4 w-4 sm:h-3.5 sm:w-3.5" />}
            <span className="sr-only sm:not-sr-only">{linkCopied ? t("recipe.linkCopied") : t("recipe.share")}</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className={`${SECONDARY_ACTION} hidden md:inline-flex`}
            aria-label={t("recipe.print", "Print recipe")}
          >
            <Printer className="h-3.5 w-3.5" />
            {t("recipe.print", "Print")}
          </button>
        </div>
        <p role="status" className="sr-only">{linkCopied ? t("recipe.linkCopied") : ""}</p>

      </div>

      <div className="px-6 mt-8">

      {/* History */}
      {recipe.history && (
        <section className="relative mb-8 rounded-[1.5rem] bg-surface-low px-8 py-7 overflow-hidden max-w-4xl mx-auto">
          <BookOpen className="absolute right-6 bottom-4 h-24 w-24 text-primary opacity-[0.07] pointer-events-none" strokeWidth={1.5} />
          <h2 className="font-headline text-xl font-bold mb-4 tracking-[-0.02em] text-primary">{t("recipe.history")}</h2>
          <p className="text-sm leading-relaxed text-foreground italic">{recipe.history}</p>
        </section>
      )}

      {/* Tab Switcher, sticky on mobile/tablet, hidden on large screens.
          Wrapper bleeds full-width with an opaque bg so scrolling content
          doesn't show through the pill's transparent gaps while pinned. */}
      <div className="sticky top-0 z-30 -mx-6 px-6 pt-2 pb-4 bg-surface lg:hidden print:hidden">
      <div
        role="tablist"
        aria-label={t("recipe.sections")}
        onKeyDown={handleTabKeyDown}
        className={`bg-surface-high rounded-full p-1.5 flex max-w-2xl mx-auto shadow-sm ${reduceMotion ? "" : "tab-list-enter"}`}
      >
        <button
          type="button"
          ref={ingredientsTabRef}
          id={ingredientsTabId}
          role="tab"
          aria-selected={activeTab === "ingredients"}
          aria-controls={ingredientsPanelId}
          tabIndex={activeTab === "ingredients" ? 0 : -1}
          onClick={() => setActiveTab("ingredients")}
          className={`relative flex-1 rounded-full py-2.5 text-xs font-semibold uppercase tracking-widest transition-colors cursor-pointer ${
            activeTab === "ingredients"
              ? "text-primary-foreground"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {activeTab === "ingredients" && <span ref={tabIndicatorRef} className="absolute inset-0 gradient-primary rounded-full" />}
          <span className="relative z-10">{t("recipe.ingredients")}</span>
        </button>
        <button
          type="button"
          ref={instructionsTabRef}
          id={instructionsTabId}
          role="tab"
          aria-selected={activeTab === "instructions"}
          aria-controls={instructionsPanelId}
          tabIndex={activeTab === "instructions" ? 0 : -1}
          onClick={() => setActiveTab("instructions")}
          className={`relative flex-1 rounded-full py-2.5 text-xs font-semibold uppercase tracking-widest transition-colors cursor-pointer ${
            activeTab === "instructions"
              ? "text-primary-foreground"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {activeTab === "instructions" && <span ref={tabIndicatorRef} className="absolute inset-0 gradient-primary rounded-full" />}
          <span className="relative z-10">{t("recipe.instructions")}</span>
        </button>
        <IndicatorSlide indicator={tabIndicatorRef} />
      </div>
      </div>

      {/* Tab Content, mobile only */}
      <div key={activeTab} className="tab-enter lg:hidden print:hidden">
      {activeTab === "ingredients" ? (
        <section
          id={ingredientsPanelId}
          role="tabpanel"
          aria-labelledby={ingredientsTabId}
          className="mb-8"
        >
          <div className="flex items-center justify-between mb-4">
            <span />
            {Object.values(checkedIngredients).some(Boolean) && (
              <button
                type="button"
                onClick={resetChecks}
                className="text-xs text-muted-foreground hover:text-foreground underline underline-offset-2 transition-colors cursor-pointer"
              >
                {t("recipe.resetChecks", "Reset")}
              </button>
            )}
          </div>
          {scaledNote(true)}
          <IngredientChecklist groups={recipe.ingredients} checked={checkedIngredients} onToggle={toggleIngredient} display={displayIngredient} idPrefix={`${checkboxIdBase}-mobile`} />
        </section>
      ) : (
        <section
          id={instructionsPanelId}
          role="tabpanel"
          aria-labelledby={instructionsTabId}
          className="mb-8 pb-24"
        >
          {scaledNote(false)}
          <ol className="space-y-6">
            {recipe.steps.map((step, i) => (
              <li
                key={i}
                ref={(el) => { stepRefs.current[i] = el }}
                className={`flex gap-4 rounded-xl px-3 py-3 -mx-3 transition-colors duration-200 ${
                  i === currentStep
                    ? "bg-primary/8 border-l-4 border-primary pl-2"
                    : ""
                }`}
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full gradient-primary text-primary-foreground text-sm font-bold">
                  {i + 1}
                </span>
                <div className="pt-1 flex-1">
                  <p className="text-base leading-relaxed">{step.text}</p>
                  {step.image && (
                    <img
                      src={`${BASE}${step.image}`}
                      alt={step.text}
                      className="mt-3 rounded-xl max-w-full"
                      loading="lazy"
                    />
                  )}
                  <div className="flex flex-wrap items-center gap-x-3">
                    <button
                      type="button"
                      onClick={() => speakingStep === i ? stopSpeaking() : speakText(step.text, i)}
                      aria-label={speakingStep === i ? t("recipe.stopReading", "Stop reading") : t("recipe.readAloud", "Read aloud")}
                      title={speakingStep === i ? t("recipe.stopReading", "Stop reading") : t("recipe.readAloud", "Read aloud")}
                      className={`mt-2 -ml-1.5 inline-flex h-8 w-8 items-center justify-center rounded-full hover:bg-surface-high transition-colors cursor-pointer print:hidden ${
                        speakingStep === i ? "text-primary" : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {speakingStep === i ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                    </button>
                    {step.timers && (
                      <StepTimerButtons slug={recipe.slug} recipeTitle={recipe.title} step={i} timers={step.timers} />
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}
      </div>

      {/* Two-column layout, large screens & landscape tablets */}
      {showColumns && <div className="hidden lg:grid print:grid grid-cols-[minmax(0,300px)_1fr] gap-12 mb-8 max-w-4xl mx-auto print:grid-cols-1 print:gap-6">
        {/* Ingredients column, pinned while the steps scroll by */}
        <section className="lg:sticky lg:top-6 lg:self-start lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto print:static print:max-h-none print:overflow-visible">
          <div className="flex items-center justify-between mb-6">
            <h2 className="font-headline text-xl font-bold tracking-[-0.02em] text-primary">{t("recipe.ingredients")}</h2>
            {Object.values(checkedIngredients).some(Boolean) && (
              <button
                type="button"
                onClick={resetChecks}
                className="text-xs text-muted-foreground hover:text-foreground underline underline-offset-2 transition-colors cursor-pointer"
              >
                {t("recipe.resetChecks", "Reset")}
              </button>
            )}
          </div>
          {scaledNote(true)}
          <IngredientChecklist groups={recipe.ingredients} checked={checkedIngredients} onToggle={toggleIngredient} display={displayIngredient} idPrefix={`${checkboxIdBase}-desktop`} />
        </section>

        {/* Instructions column */}
        <section>
          <h2 className="font-headline text-xl font-bold tracking-[-0.02em] mb-6 text-primary">{t("recipe.instructions")}</h2>
          <ol className="space-y-6">
            {recipe.steps.map((step, i) => (
              <li key={i} className="flex gap-4">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full gradient-primary text-primary-foreground text-sm font-bold">
                  {i + 1}
                </span>
                <div className="pt-1 flex-1">
                  <p className="text-base leading-relaxed">{step.text}</p>
                  {step.image && (
                    <img
                      src={`${BASE}${step.image}`}
                      alt={step.text}
                      className="mt-3 rounded-xl max-w-full"
                      loading="lazy"
                    />
                  )}
                  <div className="flex flex-wrap items-center gap-x-3">
                    <button
                      type="button"
                      onClick={() => speakingStep === i ? stopSpeaking() : speakText(step.text, i)}
                      aria-label={speakingStep === i ? t("recipe.stopReading", "Stop reading") : t("recipe.readAloud", "Read aloud")}
                      title={speakingStep === i ? t("recipe.stopReading", "Stop reading") : t("recipe.readAloud", "Read aloud")}
                      className={`mt-2 -ml-1.5 inline-flex h-8 w-8 items-center justify-center rounded-full hover:bg-surface-high transition-colors cursor-pointer print:hidden ${
                        speakingStep === i ? "text-primary" : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {speakingStep === i ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                    </button>
                    {step.timers && (
                      <StepTimerButtons slug={recipe.slug} recipeTitle={recipe.title} step={i} timers={step.timers} />
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </section>
      </div>}

      {/* Tips */}
      {recipe.tips && recipe.tips.length > 0 && (
        <section className="relative mb-8 rounded-[1.5rem] bg-surface-low px-8 py-7 overflow-hidden max-w-4xl mx-auto">
          <UtensilsCrossed className="absolute right-6 bottom-4 h-24 w-24 text-primary opacity-[0.07] pointer-events-none" strokeWidth={1.5} />
          <h2 className="font-headline text-xl font-bold mb-4 tracking-[-0.02em] text-primary">{t("recipe.tips")}</h2>
          <div className="space-y-2">
            {recipe.tips.map((tip, i) => (
              <p key={i} className="text-sm leading-relaxed text-foreground">{tip}</p>
            ))}
          </div>
        </section>
      )}

      {/* Source Card */}
      {recipe.source && (
        <div className="rounded-[1.5rem] bg-surface-container p-6 flex items-center gap-4 max-w-4xl mx-auto">
          <div>
            <span className="text-xs uppercase tracking-widest text-primary font-semibold block">
              {t("recipe.source")}
            </span>
            <span className="font-semibold text-foreground">{recipe.source}</span>
          </div>
        </div>
      )}

      {/* Tags: a way out to similar recipes, so they come after the recipe itself */}
      {recipe.tags.length > 0 && (
        <ul className="flex flex-wrap gap-2 max-w-4xl mx-auto mt-8 print:hidden">
          {recipe.tags.map((tag) => (
            <li key={tag}>
              <Link
                to={`/recipes?tag=${encodeURIComponent(tag)}`}
                className="inline-flex items-center rounded-full border border-border px-3 py-1.5 text-sm text-muted-foreground hover:bg-primary/10 hover:border-primary/30 hover:text-primary transition-colors"
              >
                {tag}
              </Link>
            </li>
          ))}
        </ul>
      )}

      {recipe.related && recipe.related.length > 0 && <RelatedRecipes slugs={recipe.related} />}
      </div>

      {/* Step navigator sticky bar, mobile only, portaled to body */}
      {recipe.steps.length > 0 && createPortal(
        <div className="lg:hidden fixed bottom-0 inset-x-0 z-50 bg-background border-t border-border pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] print:hidden">
          {/* Ingredients handle: tap or pull up to check quantities without leaving the steps */}
          {activeTab === "instructions" && !ingredientsSheetOpen && (
            <button
              type="button"
              onClick={openIngredientsSheet}
              onPointerDown={(e) => watchPullUp(e, openIngredientsSheet)}
              aria-haspopup="dialog"
              className="absolute left-1/2 -translate-x-1/2 bottom-full -mb-px touch-none inline-flex items-center gap-1.5 rounded-t-2xl border border-b-0 border-border bg-background px-4 pt-1.5 pb-1 text-xs font-semibold uppercase tracking-widest text-muted-foreground hover:text-primary transition-colors cursor-pointer"
            >
              <ChevronUp className="h-3.5 w-3.5" />
              {t("recipe.ingredients")}
              {checkedCount > 0 && (
                <span className="tabular-nums text-primary">{checkedCount}/{ingredientCount}</span>
              )}
            </button>
          )}
          {activeTab === "ingredients" ? (
            <div className="flex items-center justify-end py-3 px-4 pb-4">
              <button
                type="button"
                onClick={() => goToStep(currentStep)}
                className="inline-flex items-center gap-1 text-sm font-semibold gradient-primary text-primary-foreground px-4 py-1.5 rounded-lg cursor-pointer"
              >
                {t("recipe.goToSteps")}
                <ArrowLeft className="h-4 w-4 rotate-180" aria-hidden="true" />
              </button>
            </div>
          ) : (
          <>
          {/* Progress bar */}
          <div className="h-1 bg-border">
            <div
              className="h-full bg-primary transition-all duration-300 ease-out"
              style={{ width: `${((currentStep + 1) / recipe.steps.length) * 100}%` }}
            />
          </div>
          {/* Controls */}
          <div className="flex items-center justify-between py-3 px-4 pb-4">
            <button
              type="button"
              onClick={() => goToStep(currentStep - 1)}
              disabled={currentStep === 0}
              className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground disabled:opacity-40 disabled:cursor-not-allowed hover:text-foreground transition-colors px-3 py-1.5 rounded-lg hover:bg-surface-high cursor-pointer"
              aria-label={t("recipe.prevStep", "Previous step")}
            >
              <ArrowLeft className="h-4 w-4" />
              {t("recipe.prev", "Prev")}
            </button>

            <button
              type="button"
              onClick={(e) => openCookingMode(e.currentTarget)}
              title={t("cookingMode.start")}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-widest px-2 py-1.5 rounded-lg hover:bg-surface-high hover:text-foreground transition-colors cursor-pointer"
            >
              {t("recipe.stepOf", { current: currentStep + 1, total: recipe.steps.length, defaultValue: `Step ${currentStep + 1} of ${recipe.steps.length}` })}
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => goToStep(currentStep + 1)}
              disabled={currentStep === recipe.steps.length - 1}
              className="inline-flex items-center gap-1 text-sm font-semibold gradient-primary text-primary-foreground disabled:opacity-40 disabled:cursor-not-allowed px-4 py-1.5 rounded-lg cursor-pointer transition-opacity"
              aria-label={t("recipe.nextStep", "Next step")}
            >
              {t("recipe.next", "Next")}
              <ArrowLeft className="h-4 w-4 rotate-180" />
            </button>
          </div>
          </>
          )}
        </div>,
        document.body
      )}

      {cookingMode && recipe.steps.length > 0 && (
        <cookingModeChunk.Page
          recipe={recipe}
          step={Math.min(currentStep, recipe.steps.length - 1)}
          onStepChange={setCurrentStep}
          onClose={closeCookingMode}
          displayIngredient={displayIngredient}
          speakingStep={speakingStep}
          onSpeak={(i) => speakText(recipe.steps[i].text, i)}
          onStopSpeaking={stopSpeaking}
          onLoadError={() => setCookingMode(false)}
        />
      )}

      {ingredientsSheetMounted && (
        <ingredientsSheetChunk.Page
          open={ingredientsSheetOpen}
          onClose={closeIngredientsSheet}
          checkedCount={checkedCount}
          ingredientCount={ingredientCount}
          onLoadError={() => { closeIngredientsSheet(); setIngredientsSheetMounted(false) }}
        >
          {scaledNote(false)}
          <IngredientChecklist groups={recipe.ingredients} checked={checkedIngredients} onToggle={toggleIngredient} display={displayIngredient} idPrefix={`${checkboxIdBase}-sheet`} />
        </ingredientsSheetChunk.Page>
      )}
    </div>
  )
}
