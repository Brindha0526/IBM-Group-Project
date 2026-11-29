// lib/goal-suggestions.ts
// "Ideas for next week": for "get more of" goals the user met on fewer than
// half of their logged days, suggest foods rich in that nutrient from the
// curated seed list — filtered by their allergens and dietary rules, and
// favouring their cuisines. Deterministic (no AI), so it's tested.
//
// Never suggests anything for calories or for "limit" goals (e.g. sodium):
// GUIDELINES — no pressure around eating less, and no "bad foods" framing.

import { matchAllergens, normalizeAllergen } from '@/lib/safety'
import { checkDietRestrictions, type DietRestriction } from '@/lib/diet-rules'
import { goalLabel, isCalorieNutrient, type GoalWeekStats } from '@/lib/summary'
import type { SeedFood } from '@/types/foods'

/** Goal nutrient → the highlight name used in data/seed-foods.ts */
const GOAL_TO_HIGHLIGHT: Record<string, string> = {
  iron: 'Iron',
  fiber: 'Fibre',
  fibre: 'Fibre',
  'dietary fiber': 'Fibre',
  protein: 'Protein',
  calcium: 'Calcium',
  'vitamin b12': 'Vitamin B12',
  'vitamin b-12': 'Vitamin B12',
  b12: 'Vitamin B12',
  'vitamin d': 'Vitamin D',
}

/** How each highlight reads mid-sentence ("foods rich in iron") */
const NUTRIENT_DISPLAY: Record<string, string> = {
  Iron: 'iron',
  Fibre: 'fibre',
  Protein: 'protein',
  Calcium: 'calcium',
  'Vitamin B12': 'vitamin B12',
  'Vitamin D': 'vitamin D',
}

/** Goals met on fewer than this share of logged days get suggestions. */
export const MET_SHARE_THRESHOLD = 0.5

export interface SuggestedFood {
  fdcId: string
  name: string
  /** e.g. "7.5 mg per 100 g" */
  amountText: string
  cuisineMatch: boolean
}

export interface GoalSuggestion {
  goalLabel: string
  nutrientName: string
  daysMet: number
  daysLogged: number
  foods: SuggestedFood[]
}

export interface SuggestionProfile {
  allergens: string[]
  cuisines: string[]
  restrictions: DietRestriction[]
}

function fitsProfile(food: SeedFood, profile: SuggestionProfile): boolean {
  const userAllergens = profile.allergens.map(normalizeAllergen)
  if (food.allergenFlags.some((a) => userAllergens.includes(normalizeAllergen(a)))) return false
  if (matchAllergens(food.name, profile.allergens).length > 0) return false // custom allergies too
  if (checkDietRestrictions(food.name, profile.restrictions).length > 0) return false
  return true
}

function matchesCuisine(food: SeedFood, cuisines: string[]): boolean {
  const wanted = cuisines.map((c) => c.trim().toLowerCase()).filter(Boolean)
  return food.cuisineTags.some((tag) => {
    const t = tag.toLowerCase()
    return wanted.some((w) => t.includes(w) || w.includes(t))
  })
}

export function suggestFoodsForGoals(
  goalStats: GoalWeekStats[],
  foods: SeedFood[],
  profile: SuggestionProfile,
  perGoal = 4
): GoalSuggestion[] {
  const out: GoalSuggestion[] = []
  for (const stat of goalStats) {
    const { goal, daysMet, daysLogged } = stat
    if (daysLogged === 0) continue
    if (isCalorieNutrient(goal.nutrient)) continue
    // Only "get more of" goals (have a minimum); never "limit" goals
    if (goal.targetMin === null || goal.targetMin === undefined) continue
    if (daysMet / daysLogged >= MET_SHARE_THRESHOLD) continue

    const highlight = GOAL_TO_HIGHLIGHT[goal.nutrient.trim().toLowerCase()]
    if (!highlight) continue

    const candidates = foods
      .map((food) => ({ food, h: food.nutrientHighlights.find((n) => n.name === highlight) }))
      .filter((c): c is { food: SeedFood; h: NonNullable<typeof c.h> } => !!c.h && fitsProfile(c.food, profile))
      .map((c) => ({ ...c, cuisineMatch: matchesCuisine(c.food, profile.cuisines) }))
      .sort((a, b) => Number(b.cuisineMatch) - Number(a.cuisineMatch) || b.h.value - a.h.value)
      .slice(0, perGoal)

    if (candidates.length === 0) continue
    out.push({
      goalLabel: goalLabel(goal),
      nutrientName: NUTRIENT_DISPLAY[highlight] ?? highlight.toLowerCase(),
      daysMet,
      daysLogged,
      foods: candidates.map(({ food, h, cuisineMatch }) => ({
        fdcId: food.fdcId,
        name: food.name,
        amountText: `${h.value} ${h.unit} per 100 g`,
        cuisineMatch,
      })),
    })
  }
  return out
}
