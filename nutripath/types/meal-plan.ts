// types/meal-plan.ts
// Types for the AI meal plan generator (ST-7).
// The AI returns meal names + ingredient lists only — never nutrition numbers.
// All nutrition data is sourced from USDA after AI generation.

import type { SafetyLevel } from './safety'

// ---------------------------------------------------------------------------
// Raw AI output — before USDA verification
// ---------------------------------------------------------------------------

/** A single ingredient as returned by the AI (name only, no nutrition). */
export interface RawIngredient {
  name: string           // e.g. "spinach"
  servingG: number       // suggested serving in grams
}

/** A single meal as returned by the AI. */
export interface RawMeal {
  name: string           // e.g. "Lentil soup with roti"
  mealType: MealType     // 'breakfast' | 'lunch' | 'dinner' | 'snack'
  ingredients: RawIngredient[]
}

/** Full raw meal plan output from GPT-4o-mini. */
export interface RawMealPlan {
  days: RawDayPlan[]
}

export interface RawDayPlan {
  dayLabel: string       // e.g. "Day 1" or "Monday"
  meals: RawMeal[]
}

export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack'

// ---------------------------------------------------------------------------
// Verified output — after USDA + safety pipeline
// ---------------------------------------------------------------------------

/** Nutrient snapshot for one ingredient (from USDA, scaled to servingG). */
export interface IngredientNutrients {
  calories: number
  proteinG: number
  carbsG: number
  fatG: number
  fiberG: number
  sodiumMg: number
  ironMg: number
  calciumMg: number
}

/** A verified ingredient — has USDA-sourced nutrition and passed safety rules. */
export interface VerifiedIngredient {
  name: string
  fdcId: string
  servingG: number
  nutrients: IngredientNutrients
  safetyLevel: SafetyLevel
  safetyWarnings: string[]
  usdaDescription: string
}

/** An ingredient that could not be verified (USDA lookup failed). */
export interface UnverifiedIngredient {
  name: string
  servingG: number
  reason: string         // e.g. "USDA data not found"
  /**
   * 'safety' = removed by a safety rule (e.g. allergen);
   * 'diet' = conflicts with the user's dietary rules / preferences;
   * 'no-data' = USDA lookup failed
   */
  kind?: 'safety' | 'diet' | 'no-data'
}

/** True when the ingredient was deliberately removed (safety or dietary rule), not missing data. */
export function isSafetyRemoval(ing: UnverifiedIngredient): boolean {
  return (
    ing.kind === 'safety' ||
    ing.kind === 'diet' ||
    (ing.kind === undefined && ing.reason.startsWith('Safety check'))
  )
}

export type CalorieTargetSource = 'profile' | 'goal' | 'general'

/** The daily calorie range a plan was fitted to (see lib/meal-calories.ts). */
export interface CalorieTarget {
  targetKcal: number
  rangeMin: number
  rangeMax: number
  source: CalorieTargetSource
}

export type DayCalorieStatus = 'in-range' | 'below' | 'above' | 'unknown'

export interface CalorieFit {
  status: DayCalorieStatus
  /** Portion factor that was applied (1 = unchanged) */
  scale: number
  /** Supportive message when the day is under CALORIE_FLOOR */
  floorWarning?: string
}

/** A verified meal with USDA-sourced per-meal nutrient totals. */
export interface VerifiedMeal {
  name: string
  mealType: MealType
  ingredients: VerifiedIngredient[]
  unverifiedIngredients: UnverifiedIngredient[]
  totals: IngredientNutrients
  hasWarnings: boolean
}

export interface VerifiedDayPlan {
  dayLabel: string
  meals: VerifiedMeal[]
  dayTotals: IngredientNutrients
  /** How the day compares with the user's calorie range (after portion scaling) */
  calorieFit?: CalorieFit
}

/** Final verified meal plan returned to the client. */
export interface VerifiedMealPlan {
  days: VerifiedDayPlan[]
  calorieTarget?: CalorieTarget
  /** Ingredients the user said they already have (left off the grocery list) */
  pantry?: string[]
  sensitiveConditionWarning?: string
  disclaimers: string[]
}
