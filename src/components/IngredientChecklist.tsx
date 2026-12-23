import { splitQuantity } from "@/lib/scaleIngredient"
import type { RecipeDetail } from "@/types/recipe"

interface IngredientChecklistProps {
  groups: RecipeDetail["ingredients"]
  checked: Record<string, boolean>
  onToggle: (key: string) => void
  display: (item: string) => string
  /** Unique per rendered copy: the list is shown in several places (tab, column, sheet). */
  idPrefix: string
}

export function IngredientChecklist({ groups, checked, onToggle, display, idPrefix }: IngredientChecklistProps) {
  return (
    <>
    {groups.map((group, gi) => (
      <div key={gi} className="mb-6">
        {group.group && (
          <h3 className="font-semibold text-xs uppercase tracking-widest text-muted-foreground mb-4">
            {group.group}
          </h3>
        )}
        <ul className="space-y-1.5">
          {group.items.map((item, ii) => {
            const key = `${gi}-${ii}`
            const isChecked = !!checked[key]
            const inputId = `${idPrefix}-${key}`
            const [quantity, rest] = splitQuantity(display(item))
            return (
              <li key={key}>
                <label
                  htmlFor={inputId}
                  className="flex items-center gap-4 py-2 cursor-pointer group"
                >
                  <input
                    id={inputId}
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => onToggle(key)}
                    className="sr-only peer"
                  />
                  <div
                    aria-hidden="true"
                    className={`h-6 w-6 rounded-lg shrink-0 flex items-center justify-center transition-colors ${
                      isChecked
                        ? "gradient-primary"
                        : "bg-surface-lowest shadow-[inset_0_0_0_1.5px_var(--outline-variant)] group-hover:bg-surface-high"
                    } peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2`}
                  >
                    {isChecked && (
                      <svg
                        className="h-3.5 w-3.5 text-primary-foreground"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={3}
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M5 13l4 4L19 7"
                        />
                      </svg>
                    )}
                  </div>
                  <span
                    className={`text-base transition-colors ${
                      isChecked
                        ? "line-through text-outline"
                        : "text-foreground"
                    }`}
                  >
                    {/* The quantity stands out, so the list can be scanned while weighing */}
                    {quantity && <strong className="font-bold">{quantity}</strong>}
                    {rest}
                  </span>
                </label>
              </li>
            )
          })}
        </ul>
      </div>
    ))}
    </>
  )
}
