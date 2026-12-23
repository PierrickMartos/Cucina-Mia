import { useEffect, useId, useRef, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { useTranslation } from "react-i18next"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"
import { X } from "lucide-react"

interface IngredientsSheetProps {
  open: boolean
  onClose: () => void
  checkedCount: number
  ingredientCount: number
  children: ReactNode
}

/** Ingredients over the steps, mobile only, opened from the step navigator. In its own chunk, with the motion library. */
export function IngredientsSheet({ open, onClose, checkedCount, ingredientCount, children }: IngredientsSheetProps) {
  const { t } = useTranslation()
  const reduceMotion = useReducedMotion()
  const titleId = useId()
  const closeRef = useRef<HTMLButtonElement>(null)
  const onCloseRef = useRef(onClose)
  useEffect(() => { onCloseRef.current = onClose })

  // Close on Escape, focus the close button on opening
  useEffect(() => {
    if (!open) return
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onCloseRef.current() }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open])

  return createPortal(
    <AnimatePresence>
      {open && (
        <div key="ingredients-sheet" className="lg:hidden fixed inset-0 z-[70] print:hidden">
          <motion.div
            className="absolute inset-0 bg-black/50"
            role="presentation"
            onClick={onClose}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="absolute inset-x-0 bottom-0 flex max-h-[75dvh] flex-col rounded-t-3xl bg-background shadow-ambient pb-[env(safe-area-inset-bottom)]"
            initial={reduceMotion ? { opacity: 0 } : { y: "100%" }}
            animate={reduceMotion ? { opacity: 1 } : { y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { y: "100%" }}
            transition={{ type: "spring", stiffness: 400, damping: 40 }}
          >
            {/* Header: pull down to close */}
            <motion.div
              onPanEnd={(_, info) => { if (info.offset.y > 40) onClose() }}
              className="shrink-0 touch-none px-6 pt-3 pb-3 border-b border-border"
            >
              <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-border" aria-hidden="true" />
              <div className="flex items-center justify-between gap-4">
                <h2 id={titleId} className="font-headline text-xl font-bold tracking-[-0.02em] text-primary">
                  {t("recipe.ingredients")}
                  <span className="ml-2 text-xs font-body font-semibold text-muted-foreground tabular-nums">
                    {checkedCount}/{ingredientCount}
                  </span>
                </h2>
                <button
                  ref={closeRef}
                  type="button"
                  onClick={onClose}
                  aria-label={t("common.close")}
                  className="cursor-pointer inline-flex h-9 w-9 items-center justify-center rounded-full bg-surface-high text-muted-foreground hover:text-foreground transition-colors"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </motion.div>
            <div className="overflow-y-auto overscroll-contain px-6 pt-4 pb-8">{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  )
}
