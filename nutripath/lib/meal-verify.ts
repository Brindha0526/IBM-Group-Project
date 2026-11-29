// lib/meal-verify.ts
// Turns AI meal suggestions (names + grams) into verified meals: USDA lookup
// for every ingredient, then the deterministic safety rules (allergens,
// medications, missing data) and the user's dietary rules. Blocked or
// conflicting ingredients are dropped with a reason; nutrients come only
// from USDA. Shared by the plan and swap routes.

import { searchFoods, getFoodDetail } from '@/lib/usda'
import { runSafetyRules } from '@/lib/safety'
import { checkDietRestrictions, type DietRestriction } from '@/lib/diet-rules'
import { sumNutrients } from '@/lib/meal-calories'
import type { ProfileInput, FoodInput } from '@/types/safety'
import type {
  RawMeal,
  RawIngredient,
  VerifiedDayPlan,
  VerifiedMeal,
  VerifiedIngredient,
  UnverifiedIngredient,
  IngredientNutrients,
} from '@/types/meal-plan'

// ---------------------------------------------------------------------------
// USDA nutrient extraction helpers
// ---------------------------------------------------------------------------

/** USDA nutrient IDs for the nutrients we care about */
const NUTRIENT_IDS = {
  energy:   [1008, 2047, 2048], // Energy (kcal)
  protein:  [1003],             // Protein
  carbs:    [1005],             // Carbohydrate, by difference
  fat:      [1004],             // Total lipid (fat)
  fiber:    [1079],             // Fiber, total dietary
  sodium:   [1093],             // Sodium, Na
  iron:     [1089],             // Iron, Fe
  calcium:  [1087],             // Calcium, Ca
}

function extractNutrient(
  nutrients: Array<{ nutrientId: number; value: number }>,
  ids: number[]
): number {
  for (const id of ids) {
    const n = nutrients.find((n) => n.nutrientId === id)
    if (n !== undefined) return n.value
  }
  return 0
}

/** Scale a per-100g nutrient value to the actual serving size. */
function scaleNutrients(
  raw: { nutrientId: number; value: number }[],
  servingG: number
): IngredientNutrients {
  const scale = servingG / 100
  return {
    calories:  Math.round(extractNutrient(raw, NUTRIENT_IDS.energy)  * scale * 10) / 10,
    proteinG:  Math.round(extractNutrient(raw, NUTRIENT_IDS.protein) * scale * 10) / 10,
    carbsG:    Math.round(extractNutrient(raw, NUTRIENT_IDS.carbs)   * scale * 10) / 10,
    fatG:      Math.round(extractNutrient(raw, NUTRIENT_IDS.fat)     * scale * 10) / 10,
    fiberG:    Math.round(extractNutrient(raw, NUTRIENT_IDS.fiber)   * scale * 10) / 10,
    sodiumMg:  Math.round(extractNutrient(raw, NUTRIENT_IDS.sodium)  * scale * 10) / 10,
    ironMg:    Math.round(extractNutrient(raw, NUTRIENT_IDS.iron)    * scale * 10) / 10,
    calciumMg: Math.round(extractNutrient(raw, NUTRIENT_IDS.calcium) * scale * 10) / 10,
  }
}


// ---------------------------------------------------------------------------
// Ingredient verification — USDA lookup + safety check
// ---------------------------------------------------------------------------

function dietRemoval(ing: RawIngredient, broken: string[]): UnverifiedIngredient {
  return {
    name: ing.name,
    servingG: ing.servingG,
    reason: `Doesn't fit your food preferences (${broken.join(', ')})`,
    kind: 'diet',
  }
}

async function verifyIngredient(
  ing: RawIngredient,
  profileInput: ProfileInput,
  restrictions: DietRestriction[]
): Promise<{ verified: VerifiedIngredient | null; unverified: UnverifiedIngredient | null }> {
  // 0. Dietary rules / preferences on the ingredient name (no lookup needed)
  const brokenByName = checkDietRestrictions(ing.name, restrictions)
  if (brokenByName.length > 0) {
    return { verified: null, unverified: dietRemoval(ing, brokenByName) }
  }

  // 1. USDA search
  const results = await searchFoods(ing.name)
  if (results.length === 0) {
    return {
      verified: null,
      unverified: { name: ing.name, servingG: ing.servingG, reason: 'USDA data not found', kind: 'no-data' },
    }
  }

  // Pick the first Foundation or SR Legacy result for reliability
  const best =
    results.find((r) => r.dataType === 'Foundation' || r.dataType === 'SR Legacy') ??
    results[0]

  // 2. Full nutrient detail
  const detail = await getFoodDetail(best.fdcId)
  if (!detail) {
    return {
      verified: null,
      unverified: { name: ing.name, servingG: ing.servingG, reason: 'USDA detail fetch failed', kind: 'no-data' },
    }
  }

  // 3. Build FoodInput for safety rules
  const foodInput: FoodInput = {
    fdcId: detail.fdcId,
    name: detail.description,
    // Parse ingredient text from USDA if available
    // Always include the ingredient name and the USDA description so allergens
    // are caught even when USDA has no ingredient list (SR Legacy / Foundation).
    ingredients: [
      ing.name.toLowerCase(),
      detail.description.toLowerCase(),
      ...(detail.ingredients
        ? detail.ingredients
            .toLowerCase()
            .split(/[,;]/)
            .map((s) => s.trim())
            .filter(Boolean)
        : []),
    ],
    calories: extractNutrient(
      detail.nutrients.map((n) => ({ nutrientId: n.nutrientId, value: n.value })),
      NUTRIENT_IDS.energy
    ),
    nutrients: Object.fromEntries(
      detail.nutrients.map((n) => [n.nutrientName.toLowerCase(), n.value])
    ),
  }

  // 4. Run safety rules. These run for every user: general-only mode limits
  //    how tailored the advice is, never the allergen/medication protections
  //    (GUIDELINES rule 3: allergens are blocked from ALL plans).
  const safetyResult = runSafetyRules(foodInput, profileInput)

  // 4b. Dietary rules on the matched USDA food (e.g. "stock" → "Soup, chicken broth")
  const brokenByFood = checkDietRestrictions(detail.description, restrictions)
  if (safetyResult.level !== 'block' && brokenByFood.length > 0) {
    return { verified: null, unverified: dietRemoval(ing, brokenByFood) }
  }

  if (safetyResult.level === 'block') {
    // Blocked ingredients are dropped
    return {
      verified: null,
      unverified: {
        name: ing.name,
        servingG: ing.servingG,
        reason: `Safety check: ${safetyResult.warnings.join('; ')}`,
        kind: 'safety',
      },
    }
  }

  const nutrients = scaleNutrients(
    detail.nutrients.map((n) => ({ nutrientId: n.nutrientId, value: n.value })),
    ing.servingG
  )

  return {
    verified: {
      name: ing.name,
      fdcId: detail.fdcId,
      servingG: ing.servingG,
      nutrients,
      safetyLevel: safetyResult.level,
      safetyWarnings: safetyResult.warnings,
      usdaDescription: detail.description,
    },
    unverified: null,
  }
}

// ---------------------------------------------------------------------------
// Meal verification
// ---------------------------------------------------------------------------

export async function verifyMeal(
  meal: RawMeal,
  profileInput: ProfileInput,
  restrictions: DietRestriction[]
): Promise<VerifiedMeal> {
  // Verify all ingredients in parallel
  const results = await Promise.all(
    meal.ingredients.map((ing) => verifyIngredient(ing, profileInput, restrictions))
  )

  const verified: VerifiedIngredient[] = results
    .map((r) => r.verified)
    .filter((v): v is VerifiedIngredient => v !== null)

  const unverified: UnverifiedIngredient[] = results
    .map((r) => r.unverified)
    .filter((u): u is UnverifiedIngredient => u !== null)

  const totals = sumNutrients(verified.map((v) => v.nutrients))
  // Missing USDA data alone isn't a warning; safety notes and removals are
  const hasWarnings =
    unverified.some((u) => u.kind === 'safety' || u.kind === 'diet') ||
    verified.some((v) => v.safetyLevel === 'warn')

  return {
    name: meal.name,
    mealType: meal.mealType,
    ingredients: verified,
    unverifiedIngredients: unverified,
    totals,
    hasWarnings,
  }
}

// ---------------------------------------------------------------------------
// Fraction of ingredients that were blocked in a plan (used for retry logic)
// ---------------------------------------------------------------------------

export function blockedFraction(days: VerifiedDayPlan[]): number {
  let total = 0
  let blocked = 0
  for (const day of days) {
    for (const meal of day.meals) {
      total += meal.ingredients.length + meal.unverifiedIngredients.length
      blocked += meal.unverifiedIngredients.length
    }
  }
  return total === 0 ? 0 : blocked / total
}
