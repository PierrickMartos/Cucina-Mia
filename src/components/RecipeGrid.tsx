import { memo, startTransition, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { useLocation } from "react-router-dom"
import { RecipeCard } from "@/components/RecipeCard"
import { Skeleton } from "@/components/ui/skeleton"
import { useReducedMotion } from "@/hooks/useReducedMotion"
import { savedScrollTop, scroller } from "@/lib/scrollRestoration"
import type { RecipeSummary } from "@/types/recipe"

const STAGGER_MS = 60
const MAX_STAGGER_MS = 300

// Fills a tall desktop screen (4 columns), or three phone screens (1 column)
const firstCards = () => (window.innerWidth < 640 ? 8 : 24)
const BATCH_CARDS = 36
// Within this scroll distance, the first cards still fill the screen
const NEAR_TOP_PX = 600

export function RecipesNotFound() {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col items-center text-center py-8 text-muted-foreground">
      <img
        src={`${import.meta.env.BASE_URL}images/empty-state.webp`}
        alt=""
        className="w-96 sm:w-[36rem] mb-2 opacity-90"
      />
      <p className="text-xs text-muted-foreground mb-6">
        {t("credits.imageBy")} <a href="https://pixabay.com/users/flutie8211-17475707/?utm_source=link-attribution&utm_medium=referral&utm_campaign=image&utm_content=10203854" target="_blank" rel="noopener noreferrer" className="underline">Vicki Hamilton</a> {t("credits.from")} <a href="https://pixabay.com/?utm_source=link-attribution&utm_medium=referral&utm_campaign=image&utm_content=10203854" target="_blank" rel="noopener noreferrer" className="underline">Pixabay</a>
      </p>
      <p className="text-lg font-headline text-foreground">{t("recipes.noResults")}</p>
      <p className="text-sm mt-1">{t("recipes.noResultsHint")}</p>
    </div>
  )
}

const VISIBLE_THRESHOLD = 0.1
let observer: IntersectionObserver | null = null
const onVisible = new Map<Element, () => void>()

function unwatch(el: Element) {
  observer?.unobserve(el)
  onVisible.delete(el)
  if (onVisible.size > 0) return
  observer?.disconnect()
  observer = null
}

/** Calls `callback` once, when the element comes into view. One observer serves all the cards. */
function watchVisible(el: Element, callback: () => void) {
  observer ??= new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) continue
        onVisible.get(target)?.()
        unwatch(target)
      }
    },
    { threshold: VISIBLE_THRESHOLD }
  )
  onVisible.set(el, callback)
  observer.observe(el)
  return () => unwatch(el)
}

interface AnimateInViewProps {
  children: React.ReactNode
  index: number
  /** Already seen before it was mounted again: do not wait for it to come into view. */
  seen?: boolean
  onSeen?: () => void
}

export function AnimateInView({ children, index, seen = false, onSeen }: AnimateInViewProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(seen)
  const reduceMotion = useReducedMotion()

  useEffect(() => {
    const el = ref.current
    if (!el || visible) return
    return watchVisible(el, () => {
      setVisible(true)
      onSeen?.()
    })
  }, [visible, onSeen])

  if (reduceMotion) {
    return <div>{children}</div>
  }

  return (
    <div
      ref={ref}
      className={visible ? "card-enter" : "opacity-0"}
      style={visible ? ({ "--stagger-delay": `${Math.min(index * STAGGER_MS, MAX_STAGGER_MS)}ms` } as React.CSSProperties) : undefined}
    >
      {children}
    </div>
  )
}

const sameCards = (a: RecipeSummary[], b: RecipeSummary[]) =>
  a === b || (a.length === b.length && a.every((recipe, i) => recipe === b[i]))

/**
 * Number of cards to render: the first screen at once, then the others in the background.
 * All the cards end up in the page, so find in page, the scrollbar and the keyboard work as usual.
 */
function useProgressiveCount(recipes: RecipeSummary[]) {
  const { key } = useLocation()
  const [shown, setShown] = useState(() => ({ recipes, count: firstCards() }))
  let count = shown.count
  if (!sameCards(shown.recipes, recipes)) {
    // A new list starts again from the first screen.
    // Further down the page, fewer cards would move the scroll position.
    if (savedScrollTop(key) <= NEAR_TOP_PX) count = firstCards()
    setShown({ recipes, count })
  }

  // Back to a list that was left further down: the page must be tall enough before the first paint
  useLayoutEffect(() => {
    const main = scroller()
    const target = savedScrollTop(key)
    if (!main || target === 0 || count >= recipes.length) return
    const missing = target + main.clientHeight - main.scrollHeight
    if (missing <= 0) return
    const cardHeight = main.scrollHeight / count
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the number of cards depends on the measured layout
    setShown({ recipes, count: count + Math.ceil(missing / cardHeight) })
  }, [key, recipes, count])

  useEffect(() => {
    if (count >= recipes.length) return
    // After a frame, so that the browser paints what is ready first. The separate task also matters:
    // React renders transitions synchronously during a popstate event (back button).
    let timer: ReturnType<typeof setTimeout>
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => startTransition(() => setShown({ recipes, count: count + BATCH_CARDS })))
    })
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
    }
  }, [recipes, count])

  return count
}

function Cards({ recipes }: { recipes: RecipeSummary[] }) {
  const { t, i18n } = useTranslation()
  const { language } = i18n
  const count = useProgressiveCount(recipes)
  // A new order mounts most cards again: those already seen must not wait for the scroll once more
  const [seen] = useState(() => new Set<string>())
  return useMemo(
    () => (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
        {recipes.slice(0, count).map((recipe, index) => (
          <AnimateInView key={recipe.slug} index={index} seen={seen.has(recipe.slug)} onSeen={() => seen.add(recipe.slug)}>
            <RecipeCard recipe={recipe} t={t} language={language} />
          </AnimateInView>
        ))}
      </div>
    ),
    [recipes, count, seen, t, language]
  )
}

interface RecipeGridProps {
  recipes: RecipeSummary[]
  loading?: boolean
}

export const RecipeGrid = memo(function RecipeGrid({ recipes, loading = false }: RecipeGridProps) {
  if (loading) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="space-y-3">
            <Skeleton className="aspect-[4/3] w-full rounded-[1.5rem]" />
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
          </div>
        ))}
      </div>
    )
  }

  if (recipes.length === 0) {
    return <RecipesNotFound />
  }

  return <Cards recipes={recipes} />
})
