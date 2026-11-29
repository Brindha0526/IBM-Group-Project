'use client'

// app/(app)/plan/page.tsx
// AI Meal Plan Generator — ST-7
//
// Generates a 1-day or 7-day plan via POST /api/ai/meal-plan.
// Every ingredient is USDA-verified and safety-checked on the server.
// Nutrition numbers are USDA-sourced — the AI never produces them.
// A "Not medical advice" note is shown per GUIDELINES §Safety rules rule 9.

import { createContext, useContext, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { buildMealPrefill, saveMealPrefill } from '@/lib/meal-prefill'
import {
  GROCERY_CHANGED_EVENT,
  isMealInList,
  loadGroceryItems,
  mealToGroceryItems,
  mergeGroceryItems,
  saveGroceryItems,
} from '@/lib/grocery'
import { isPantryItem, parsePantryInput, PANTRY_STORAGE_KEY, MAX_PANTRY_ITEMS } from '@/lib/pantry'
import { replaceMealInDay } from '@/lib/meal-calories'

/** Ingredients the user has at home, for the plan currently shown */
const PantryContext = createContext<string[]>([])

/** Replaces one meal in the plan; resolves to an error message, or null on success */
type SwapMeal = (dayIndex: number, mealIndex: number) => Promise<string | null>
const SwapContext = createContext<SwapMeal | null>(null)

const PLAN_SESSION_KEY = 'nutripath_meal_plan'

function SwapMealButton({ dayIndex, mealIndex }: { dayIndex: number; mealIndex: number }) {
  const swap = useContext(SwapContext)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!swap) return null

  async function handleClick() {
    setBusy(true)
    setError(null)
    const err = await swap!(dayIndex, mealIndex)
    setBusy(false)
    if (err) setError(err)
  }

  return (
    <span className="flex flex-col items-end">
      <button
        type="button"
        onClick={handleClick}
        disabled={busy}
        title="Get a different meal that still fits your profile"
        className="text-xs font-medium rounded px-3 py-1.5 border border-gray-300 bg-white text-gray-700 hover:border-blue-400 hover:text-blue-700 disabled:opacity-60"
      >
        {busy ? 'Finding another…' : '↻ Swap meal'}
      </button>
      {error && <span className="mt-1 max-w-xs text-right text-xs text-red-600">{error}</span>}
    </span>
  )
}
import type {
  VerifiedMealPlan,
  VerifiedDayPlan,
  VerifiedMeal,
  VerifiedIngredient,
  UnverifiedIngredient,
  IngredientNutrients,
  MealType,
} from '@/types/meal-plan'
import { isSafetyRemoval } from '@/types/meal-plan'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function mealTypeLabel(type: MealType): string {
  return type.charAt(0).toUpperCase() + type.slice(1)
}

function fmt(val: number, decimals = 1): string {
  return val.toFixed(decimals)
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function NutrientRow({
  label,
  value,
  unit,
}: {
  label: string
  value: number
  unit: string
}) {
  return (
    <div className="flex justify-between text-xs text-gray-700 py-0.5">
      <span className="text-gray-500">{label}</span>
      <span className="font-medium tabular-nums">
        {fmt(value)} {unit}
      </span>
    </div>
  )
}

function NutrientPanel({
  totals,
  hideCalories,
}: {
  totals: IngredientNutrients
  hideCalories?: boolean
}) {
  return (
    <div className="rounded bg-gray-50 border border-gray-100 px-3 py-2 space-y-0.5">
      {!hideCalories && (
        <NutrientRow label="Calories" value={totals.calories} unit="kcal" />
      )}
      <NutrientRow label="Protein"  value={totals.proteinG}  unit="g" />
      <NutrientRow label="Carbs"    value={totals.carbsG}    unit="g" />
      <NutrientRow label="Fat"      value={totals.fatG}      unit="g" />
      <NutrientRow label="Fibre"    value={totals.fiberG}    unit="g" />
      <NutrientRow label="Sodium"   value={totals.sodiumMg}  unit="mg" />
      <NutrientRow label="Iron"     value={totals.ironMg}    unit="mg" />
      <NutrientRow label="Calcium"  value={totals.calciumMg} unit="mg" />
    </div>
  )
}

function IngredientList({
  verified,
  unverified,
}: {
  verified: VerifiedIngredient[]
  unverified: UnverifiedIngredient[]
}) {
  const pantry = useContext(PantryContext)
  return (
    <ul className="space-y-1">
      {verified.map((ing) => (
        <li key={ing.fdcId + ing.name} className="text-sm">
          <div className="flex items-start justify-between gap-2">
            <span className="text-gray-800">
              {isPantryItem(ing.name, pantry) && (
                <span className="mr-1 rounded bg-green-50 border border-green-200 px-1 py-0.5 text-[10px] font-medium uppercase tracking-wide text-green-700" title="You said you have this">
                  have
                </span>
              )}
              {ing.name}{' '}
              <span className="text-gray-400 text-xs">
                ({ing.servingG} g · {ing.usdaDescription})
              </span>
            </span>
            {ing.safetyLevel === 'warn' && (
              <span className="shrink-0 text-xs font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5">
                ⚠ Note
              </span>
            )}
            {ing.safetyLevel === 'ok' && (
              <span className="shrink-0 text-xs font-medium text-green-700 bg-green-50 border border-green-200 rounded px-1.5 py-0.5">
                ✓ Safe
              </span>
            )}
          </div>
          {ing.safetyWarnings.length > 0 && (
            <ul className="mt-0.5 ml-2 space-y-0.5">
              {ing.safetyWarnings.map((w, i) => (
                <li key={i} className="text-xs text-amber-700">
                  {w}
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}

      {unverified.map((ing, i) =>
        isSafetyRemoval(ing) ? (
          <li key={i} className="text-sm">
            <div className="flex items-start justify-between gap-2">
              <span className="text-gray-500 line-through">{ing.name}</span>
              <span className="shrink-0 text-xs font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5">
                Removed for you
              </span>
            </div>
            <p className="text-xs text-gray-500 ml-2">{ing.reason.replace(/^Safety check:\s*/, '')}</p>
          </li>
        ) : (
          <li key={i} className="flex items-start justify-between gap-2 text-sm">
            <span className="text-gray-700">
              {ing.name}
              <span className="ml-1 text-xs text-gray-400">{ing.servingG}g</span>
            </span>
            <span className="shrink-0 text-xs text-gray-400">no USDA data</span>
          </li>
        )
      )}
    </ul>
  )
}

function SaveToGroceryButton({ meal, dayLabel }: { meal: VerifiedMeal; dayLabel: string }) {
  const pantry = useContext(PantryContext)
  const items = mealToGroceryItems(meal, dayLabel, pantry)
  const [saved, setSaved] = useState(false)

  // Read localStorage after mount (not during render) to avoid a hydration
  // mismatch, and again whenever the list changes (e.g. "Add plan to grocery list")
  useEffect(() => {
    const refresh = () => setSaved(isMealInList(loadGroceryItems(), meal.name, dayLabel))
    refresh()
    window.addEventListener(GROCERY_CHANGED_EVENT, refresh)
    return () => window.removeEventListener(GROCERY_CHANGED_EVENT, refresh)
  }, [meal.name, dayLabel])

  if (items.length === 0) return null

  function handleSave() {
    saveGroceryItems(mergeGroceryItems(loadGroceryItems(), items))
    setSaved(true)
  }

  return (
    <button
      type="button"
      onClick={handleSave}
      disabled={saved}
      className={`text-xs font-medium rounded px-3 py-1.5 transition-colors ${
        saved
          ? 'bg-green-100 text-green-700 border border-green-200 cursor-default'
          : 'bg-blue-600 text-white hover:bg-blue-700'
      }`}
    >
      {saved ? '✓ In Grocery List' : 'Save to Grocery List'}
    </button>
  )
}

/** Adds every meal in the plan to the grocery list in one go. */
function AddPlanToGroceryButton({ plan }: { plan: VerifiedMealPlan }) {
  const [done, setDone] = useState(false)
  const items = plan.days.flatMap((d) => d.meals.flatMap((m) => mealToGroceryItems(m, d.dayLabel, plan.pantry ?? [])))
  if (items.length === 0) return null

  function handleClick() {
    saveGroceryItems(mergeGroceryItems(loadGroceryItems(), items))
    setDone(true)
  }

  return done ? (
    <a href="/grocery" className="rounded border border-green-200 bg-green-50 px-3 py-1.5 text-xs font-medium text-green-700 hover:bg-green-100">
      ✓ Added — view grocery list →
    </a>
  ) : (
    <button
      type="button"
      onClick={handleClick}
      className="rounded border border-blue-300 bg-white px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50"
    >
      🛒 Add plan to grocery list
    </button>
  )
}

function LogThisMealButton({ meal, dayLabel }: { meal: VerifiedMeal; dayLabel: string }) {
  const router = useRouter()
  const [failed, setFailed] = useState(false)

  // Only USDA-verified ingredients can be logged (POST /api/log needs an fdcId)
  if (meal.ingredients.length === 0) return null

  function handleClick() {
    try {
      saveMealPrefill(buildMealPrefill(meal, dayLabel))
      router.push('/log?prefill=meal')
    } catch {
      setFailed(true) // sessionStorage unavailable (e.g. some private modes)
    }
  }

  return (
    <>
      {failed && (
        <span className="text-xs text-gray-500 self-center">Couldn&apos;t open the log. Try logging items from the Food Log page.</span>
      )}
      <button
        type="button"
        onClick={handleClick}
        className="text-xs font-medium rounded px-3 py-1.5 border border-blue-600 text-blue-700 hover:bg-blue-50 transition-colors"
      >
        Log this meal
      </button>
    </>
  )
}

function MealCard({
  meal,
  dayLabel,
  hideCalories,
  dayIndex,
  mealIndex,
}: {
  meal: VerifiedMeal
  dayLabel: string
  hideCalories: boolean
  dayIndex: number
  mealIndex: number
}) {
  const [expanded, setExpanded] = useState(true)
  const removedCount = meal.unverifiedIngredients.filter(isSafetyRemoval).length
  const noDataCount = meal.unverifiedIngredients.length - removedCount

  return (
    <div
      className={`bg-white border rounded-lg overflow-hidden ${
        meal.hasWarnings ? 'border-amber-200' : 'border-gray-200'
      }`}
    >
      {/* Meal header */}
      <div className="flex items-center justify-between px-4 py-3 bg-gray-50 border-b border-gray-100">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-blue-600 bg-blue-50 border border-blue-100 rounded px-1.5 py-0.5">
            {mealTypeLabel(meal.mealType)}
          </span>
          <h4 className="text-sm font-semibold text-gray-900">{meal.name}</h4>
        </div>
        <div className="flex items-center gap-2">
          {/* Real safety warnings on verified ingredients (e.g. allergen interaction) */}
          {meal.ingredients.some((i) => i.safetyLevel === 'warn') && (
            <span className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5">
              ⚠ Safety note
            </span>
          )}
          {/* Ingredients removed by a safety rule (e.g. on the allergen list) */}
          {removedCount > 0 && (
            <span className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5">
              {removedCount} removed for you
            </span>
          )}
          {meal.unverifiedIngredients.length === 0 && meal.ingredients.length > 0 && !meal.ingredients.some((i) => i.safetyLevel === 'warn') && (
            <span className="text-xs text-green-700 bg-green-50 border border-green-200 rounded px-1.5 py-0.5">
              ✓ All verified
            </span>
          )}
          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            className="text-xs text-gray-400 hover:text-gray-600 ml-1"
            aria-label={expanded ? 'Collapse' : 'Expand'}
          >
            {expanded ? '▲' : '▼'}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="px-4 py-3 space-y-3">
          {/* Ingredients */}
          <div>
            <p className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-2">
              Ingredients
            </p>
            <IngredientList
              verified={meal.ingredients}
              unverified={meal.unverifiedIngredients}
            />
          </div>

          {/* Per-meal nutrient totals */}
          {meal.ingredients.length > 0 && (
            <div>
              <p className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">
                Meal totals (USDA-sourced)
              </p>
              <NutrientPanel totals={meal.totals} hideCalories={hideCalories} />
            </div>
          )}

          {noDataCount > 0 && meal.ingredients.length > 0 && (
            <p className="text-xs text-gray-400">
              Totals cover {meal.ingredients.length} of {meal.ingredients.length + noDataCount} ingredients
              (USDA has no data for the rest).
            </p>
          )}

          {/* Actions — log the meal / save to grocery */}
          <div className="flex flex-wrap items-start justify-end gap-2">
            <SwapMealButton dayIndex={dayIndex} mealIndex={mealIndex} />
            <LogThisMealButton meal={meal} dayLabel={dayLabel} />
            <SaveToGroceryButton meal={meal} dayLabel={dayLabel} />
          </div>
        </div>
      )}
    </div>
  )
}

const FIT_LABELS: Record<string, { text: string; className: string }> = {
  'in-range': { text: 'within your range', className: 'text-green-700' },
  below: { text: 'a little under your range', className: 'text-gray-500' },
  above: { text: 'a little over your range', className: 'text-gray-500' },
}

function DaySection({
  day,
  dayIndex,
  hideCalories,
}: {
  day: VerifiedDayPlan
  dayIndex: number
  hideCalories: boolean
}) {
  const fit = day.calorieFit
  const fitLabel = fit ? FIT_LABELS[fit.status] : undefined
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h3 className="text-base font-bold text-gray-900">{day.dayLabel}</h3>
        {!hideCalories && (
          <span className="text-sm text-gray-500 tabular-nums">
            ~{fmt(day.dayTotals.calories, 0)} kcal
            {fitLabel && <span className={`ml-1.5 text-xs ${fitLabel.className}`}>· {fitLabel.text}</span>}
          </span>
        )}
      </div>

      {/* No numbers here, so it shows even when calories are hidden */}
      {fit?.floorWarning && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          This day came out lighter than recommended. Eating enough supports your energy — consider
          adding a snack or slightly larger portions, or generate a new plan.
        </p>
      )}

      <div className="space-y-3">
        {day.meals.map((meal, mealIndex) => (
          <MealCard
            key={`${mealIndex}-${meal.name}`}
            meal={meal}
            dayLabel={day.dayLabel}
            hideCalories={hideCalories}
            dayIndex={dayIndex}
            mealIndex={mealIndex}
          />
        ))}
      </div>

      {/* Day totals summary */}
      <details className="group">
        <summary className="cursor-pointer text-xs text-blue-600 hover:text-blue-800 select-none">
          View day totals (USDA-sourced)
        </summary>
        <div className="mt-2">
          <NutrientPanel totals={day.dayTotals} hideCalories={hideCalories} />
        </div>
      </details>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function PlanPage() {
  const [days, setDays] = useState<1 | 7>(1)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [plan, setPlan] = useState<VerifiedMealPlan | null>(null)
  // Hide calories if the user set the toggle OR disclosed an ED history.
  // Defaults to hidden until the profile loads so numbers never flash on screen.
  const [hideCalories, setHideCalories] = useState(true)
  // "Use what I have" — remembered on this device
  const [pantryInput, setPantryInput] = useState('')
  const pantryItems = parsePantryInput(pantryInput)

  useEffect(() => {
    try { setPantryInput(localStorage.getItem(PANTRY_STORAGE_KEY) ?? '') } catch { /* ignore */ }
  }, [])

  // Keep the plan for this browser session, so it survives "Log this meal",
  // the grocery list and coming back to this page
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(PLAN_SESSION_KEY)
      if (saved) setPlan(JSON.parse(saved) as VerifiedMealPlan)
    } catch { /* ignore */ }
  }, [])

  useEffect(() => {
    if (!plan) return
    try { sessionStorage.setItem(PLAN_SESSION_KEY, JSON.stringify(plan)) } catch { /* ignore */ }
  }, [plan])

  const swapMeal: SwapMeal = async (dayIndex, mealIndex) => {
    if (!plan) return 'No plan loaded.'
    const day = plan.days[dayIndex]
    const meal = day?.meals[mealIndex]
    if (!meal) return 'Meal not found.'
    try {
      const res = await fetch('/api/ai/meal-plan/swap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mealType: meal.mealType,
          mealName: meal.name,
          otherMealNames: day.meals.filter((_, i) => i !== mealIndex).map((m) => m.name),
          targetKcal: meal.totals.calories >= 50 ? Math.min(meal.totals.calories, 2500) : undefined,
          pantry: plan.pantry ?? [],
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.meal) return data.error ?? 'Could not swap this meal. Please try again.'
      setPlan((prev) => {
        if (!prev) return prev
        const days = prev.days.map((d, i) =>
          i === dayIndex ? replaceMealInDay(d, mealIndex, data.meal as VerifiedMeal, prev.calorieTarget) : d
        )
        return { ...prev, days }
      })
      return null
    } catch {
      return 'Network error — please try again.'
    }
  }

  function updatePantry(value: string) {
    setPantryInput(value)
    try { localStorage.setItem(PANTRY_STORAGE_KEY, value) } catch { /* ignore */ }
  }

  useEffect(() => {
    fetch('/api/profile/me')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const p = d?.profile
        setHideCalories(Boolean(p?.hideCalories) || Boolean(p?.hasEdHistory))
      })
      .catch(() => {/* keep hidden on error */})
  }, [])

  async function handleGenerate() {
    setLoading(true)
    setError(null)
    setPlan(null)

    try {
      const res = await fetch('/api/ai/meal-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ days, pantry: pantryItems }),
      })

      const data = await res.json()

      if (!res.ok) {
        setError(data.error ?? 'Something went wrong. Please try again.')
        return
      }

      setPlan(data.plan as VerifiedMealPlan)
    } catch {
      setError('Network error — please check your connection and try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="max-w-3xl space-y-6">
      {/* Page header */}
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Meal Plan Generator</h1>
        <p className="mt-1 text-sm text-gray-500">
          Generate a personalised meal plan. Every suggestion is verified against USDA
          FoodData Central and your safety rules before it reaches you.
        </p>
      </div>

      {/* Controls */}
      <div className="bg-white border border-gray-200 rounded-lg p-4 flex flex-wrap items-end gap-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Plan length
          </label>
          <div className="flex gap-2">
            {([1, 7] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                className={`px-4 py-2 rounded border text-sm font-medium transition-colors ${
                  days === d
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-white text-gray-700 border-gray-300 hover:border-blue-400 hover:text-blue-600'
                }`}
              >
                {d === 1 ? '1 day' : '7 days'}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={handleGenerate}
          disabled={loading}
          className="px-5 py-2 rounded bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
        >
          {loading ? 'Generating…' : 'Generate plan'}
        </button>

        <div className="basis-full">
          <label htmlFor="pantry" className="block text-sm font-medium text-gray-700 mb-1">
            Use what I have <span className="font-normal text-gray-400">(optional)</span>
          </label>
          <input
            id="pantry"
            type="text"
            value={pantryInput}
            onChange={(e) => updatePantry(e.target.value)}
            placeholder="e.g. rice, canned chickpeas, spinach, eggs"
            className="w-full rounded border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <p className="mt-1 text-xs text-gray-500">
            {pantryItems.length > 0
              ? `Meals will be built around ${pantryItems.length} ingredient${pantryItems.length === 1 ? '' : 's'} you have — they're left off your grocery list. Allergy and food-preference rules still apply.`
              : `Separate with commas (up to ${MAX_PANTRY_ITEMS}). Meals will be built around them and they won't be added to your grocery list.`}
          </p>
        </div>
      </div>

      {/* Loading */}
      {loading && (
        <div className="bg-white border border-gray-200 rounded-lg p-6 text-center">
          <div className="inline-block animate-spin rounded-full h-6 w-6 border-2 border-blue-600 border-t-transparent mb-3" />
          <p className="text-sm text-gray-600 font-medium">Generating your meal plan…</p>
          <p className="text-xs text-gray-400 mt-1">
            Checking every ingredient against USDA data and your safety rules.
            This may take up to 30 seconds.
          </p>
        </div>
      )}

      {/* Error */}
      {error && (
        <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-3 text-sm text-red-700">
          <strong>Error:</strong> {error}
        </div>
      )}

      {/* Plan results */}
      {plan && !loading && (
        <SwapContext.Provider value={swapMeal}>
        <PantryContext.Provider value={plan.pantry ?? []}>
        <div className="space-y-6">
          {/* Sensitive condition warning */}
          {plan.sensitiveConditionWarning && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 text-sm text-amber-800">
              <strong>Note:</strong> {plan.sensitiveConditionWarning}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2">
            <AddPlanToGroceryButton key={plan.days.flatMap((d) => d.meals.map((m) => m.name)).join("|")} plan={plan} />
          </div>

          {/* Calorie range the portions were sized to */}
          {plan.calorieTarget && (
            <p className="text-xs text-gray-500">
              {hideCalories
                ? 'Portion sizes are adjusted to fit your profile.'
                : `Portion sizes are adjusted to fit ${
                    plan.calorieTarget.source === 'general'
                      ? 'the general guideline of'
                      : 'your daily range of'
                  } ${plan.calorieTarget.rangeMin.toLocaleString()}–${plan.calorieTarget.rangeMax.toLocaleString()} kcal${
                    plan.calorieTarget.source === 'general' ? '.' : ' from your profile.'
                  }`}
            </p>
          )}

          {/* Day sections */}
          {plan.days.map((day, dayIndex) => (
            <DaySection key={`${dayIndex}-${day.dayLabel}`} day={day} dayIndex={dayIndex} hideCalories={hideCalories} />
          ))}

          {/* Disclaimers */}
          <div className="border-t border-gray-100 pt-4 space-y-1">
            {plan.disclaimers.map((d, i) => (
              <p key={i} className="text-xs text-gray-400">
                {d}
              </p>
            ))}
          </div>
        </div>
        </PantryContext.Provider>
        </SwapContext.Provider>
      )}

      {/* Empty state — no plan generated yet */}
      {!plan && !loading && !error && (
        <div className="bg-white border border-dashed border-gray-200 rounded-lg px-6 py-10 text-center space-y-2">
          <p className="text-gray-700 font-medium">No meal plan generated yet</p>
          <p className="text-sm text-gray-500">
            Choose a plan length above and click <strong>Generate plan</strong> to get
            started. Your profile preferences, allergens, and goals are used automatically.
          </p>
        </div>
      )}
    </div>
  )
}
