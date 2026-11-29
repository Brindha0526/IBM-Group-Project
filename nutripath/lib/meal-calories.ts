// lib/meal-calories.ts
// Keeps generated meal plans inside the user's daily calorie range.
//
// The AI suggests ingredients and rough portions; USDA gives the real
// numbers. Afterwards, any day outside the user's range has its portions
// scaled (within realistic limits) and every nutrient recomputed linearly
// from the USDA values. The AI never produces a calorie number.

import { CALORIE_FLOOR, checkCalorieFloor } from '@/lib/safety'
import type {
  CalorieFit,
  CalorieTarget,
  CalorieTargetSource,
  DayCalorieStatus,
  IngredientNutrients,
  VerifiedDayPlan,
  VerifiedMeal,
} from '@/types/meal-plan'

export type { CalorieFit, CalorieTarget, CalorieTargetSource, DayCalorieStatus }

/** DGA reference intake used when we must not personalise (general-only mode). */
export const GENERAL_DAILY_KCAL = 2000
/** Portions are never scaled beyond these factors, so meals stay realistic. */
export const MIN_SCALE = 0.6
export const MAX_SCALE = 1.6

export interface CalorieTargetInput {
  /** Profile.caloricGoalKcal — the target the user confirmed in onboarding */
  caloricGoalKcal?: number | null
  /** The user's "calories" goal row, if any */
  calorieGoal?: { targetMin?: number | null; targetMax?: number | null } | null
  /** Pregnant / kidney disease / insulin / ED history → general guidance only */
  generalOnly: boolean
}

function rangeAround(target: number, source: CalorieTargetSource): CalorieTarget {
  const targetKcal = Math.max(Math.round(target), CALORIE_FLOOR)
  return {
    targetKcal,
    rangeMin: Math.max(Math.round(targetKcal * 0.9), CALORIE_FLOOR),
    rangeMax: Math.round(targetKcal * 1.1),
    source,
  }
}

/**
 * The daily range a meal plan should land in. Never below CALORIE_FLOOR.
 * Priority: the calories goal (editable on /goals) → the target confirmed in
 * onboarding (Profile.caloricGoalKcal) → general 2,000 kcal.
 * Users in general-only mode always get the general reference (GUIDELINES rule 5).
 */
export function resolveCalorieTarget(input: CalorieTargetInput): CalorieTarget {
  if (input.generalOnly) return rangeAround(GENERAL_DAILY_KCAL, 'general')

  const g = input.calorieGoal
  if (g && (g.targetMin || g.targetMax)) {
    const min = g.targetMin ?? undefined
    const max = g.targetMax ?? undefined
    if (min && max && max >= min) {
      const mid = (min + max) / 2
      return {
        targetKcal: Math.max(Math.round(mid), CALORIE_FLOOR),
        rangeMin: Math.max(Math.round(min), CALORIE_FLOOR),
        rangeMax: Math.max(Math.round(max), CALORIE_FLOOR + 100),
        source: 'goal',
      }
    }
    return rangeAround((min ?? max)!, 'goal')
  }

  if (input.caloricGoalKcal && input.caloricGoalKcal > 0) {
    return rangeAround(input.caloricGoalKcal, 'profile')
  }

  return rangeAround(GENERAL_DAILY_KCAL, 'general')
}

// ─── Scaling ──────────────────────────────────────────────────────────────────

const NUTRIENT_KEYS: (keyof IngredientNutrients)[] = [
  'calories', 'proteinG', 'carbsG', 'fatG', 'fiberG', 'sodiumMg', 'ironMg', 'calciumMg',
]

const round1 = (n: number) => Math.round(n * 10) / 10

function zeroNutrients(): IngredientNutrients {
  return { calories: 0, proteinG: 0, carbsG: 0, fatG: 0, fiberG: 0, sodiumMg: 0, ironMg: 0, calciumMg: 0 }
}

export function sumNutrients(list: IngredientNutrients[]): IngredientNutrients {
  const out = zeroNutrients()
  for (const n of list) for (const k of NUTRIENT_KEYS) out[k] += n[k]
  for (const k of NUTRIENT_KEYS) out[k] = round1(out[k])
  return out
}

/** Grams rounded to a friendly step (5 g, or 1 g for small amounts like oil). */
function roundGrams(g: number): number {
  if (g < 20) return Math.max(1, Math.round(g))
  return Math.max(5, Math.round(g / 5) * 5)
}

export function scaleMeal(meal: VerifiedMeal, factor: number): VerifiedMeal {
  const ingredients = meal.ingredients.map((ing) => {
    const newG = roundGrams(ing.servingG * factor)
    const ratio = ing.servingG > 0 ? newG / ing.servingG : 1
    const nutrients = { ...ing.nutrients }
    for (const k of NUTRIENT_KEYS) nutrients[k] = round1(ing.nutrients[k] * ratio)
    return { ...ing, servingG: newG, nutrients }
  })
  return { ...meal, ingredients, totals: sumNutrients(ingredients.map((i) => i.nutrients)) }
}

/**
 * Scales a day's portions so its calories land at the target, if it is
 * outside the range. Scaling is clamped to MIN_SCALE…MAX_SCALE; if that is
 * not enough the day keeps the closest result and is marked below/above.
 */
export function fitDayToTarget(
  day: VerifiedDayPlan,
  target: CalorieTarget
): { day: VerifiedDayPlan; fit: CalorieFit } {
  const current = day.dayTotals.calories
  if (!(current > 0)) {
    return { day, fit: { status: 'unknown', scale: 1 } }
  }

  let factor = 1
  if (current < target.rangeMin || current > target.rangeMax) {
    factor = Math.min(Math.max(target.targetKcal / current, MIN_SCALE), MAX_SCALE)
  }

  const meals = factor === 1 ? day.meals : day.meals.map((m) => scaleMeal(m, factor))
  const dayTotals = factor === 1 ? day.dayTotals : sumNutrients(meals.map((m) => m.totals))
  return {
    day: { ...day, meals, dayTotals },
    fit: { ...dayCalorieFit(dayTotals.calories, target), scale: Math.round(factor * 100) / 100 },
  }
}

/** How a day's calories compare with the range, without changing portions. */
export function dayCalorieFit(kcal: number, target: CalorieTarget): CalorieFit {
  if (!(kcal > 0)) return { status: 'unknown', scale: 1 }
  // Rounding grams can nudge a day just outside the range; allow 2% slack
  const status: DayCalorieStatus =
    kcal < target.rangeMin * 0.98 ? 'below' : kcal > target.rangeMax * 1.02 ? 'above' : 'in-range'
  const floor = checkCalorieFloor({ totalCalories: kcal, consecutiveLowDays: 0 })
  return { status, scale: 1, floorWarning: floor.level === 'ok' ? undefined : floor.warnings[0] }
}

/**
 * Scales a (swapped-in) meal so it provides about `kcal`, within
 * MIN_SCALE…MAX_SCALE, keeping the rest of the day's balance unchanged.
 */
export function scaleMealToKcal(meal: VerifiedMeal, kcal: number): VerifiedMeal {
  const current = meal.totals.calories
  if (!(current > 0) || !(kcal > 0)) return meal
  const factor = Math.min(Math.max(kcal / current, MIN_SCALE), MAX_SCALE)
  return Math.abs(factor - 1) < 0.05 ? meal : scaleMeal(meal, factor)
}

/** Replaces one meal in a day and recomputes the day's totals and fit. */
export function replaceMealInDay(
  day: VerifiedDayPlan,
  mealIndex: number,
  meal: VerifiedMeal,
  target: CalorieTarget | undefined
): VerifiedDayPlan {
  const meals = day.meals.map((m, i) => (i === mealIndex ? meal : m))
  const dayTotals = sumNutrients(meals.map((m) => m.totals))
  return {
    ...day,
    meals,
    dayTotals,
    calorieFit: target ? dayCalorieFit(dayTotals.calories, target) : day.calorieFit,
  }
}
