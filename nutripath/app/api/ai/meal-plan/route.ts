// app/api/ai/meal-plan/route.ts
// POST /api/ai/meal-plan
//
// Pipeline (from PLAN.md §6):
//   1. Auth + load profile context (lib/meal-plan-context.ts)
//   2. Call generateMealPlan() → RawMealPlan (names + ingredients only)
//   3. For each ingredient: USDA lookup → safety + diet rules (lib/meal-verify.ts)
//      - blocked / conflicting → dropped with a reason
//   4. Scale each day into the user's calorie range (lib/meal-calories.ts)
//   5. Retry (max 2) if >50% of ingredients were dropped or a day is under the floor
//   6. Assemble VerifiedMealPlan → return to client
//
// ANTHROPIC_API_KEY stays server-side — never NEXT_PUBLIC_.

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { generateMealPlan } from '@/lib/ai'
import { fitDayToTarget, sumNutrients } from '@/lib/meal-calories'
import { sanitizePantry } from '@/lib/pantry'
import { loadPlanContext } from '@/lib/meal-plan-context'
import { verifyMeal, blockedFraction } from '@/lib/meal-verify'
import type { VerifiedMealPlan, VerifiedDayPlan } from '@/types/meal-plan'

// ---------------------------------------------------------------------------
// Request schema
// ---------------------------------------------------------------------------

const RequestSchema = z.object({
  days: z.union([z.literal(1), z.literal(7)]).default(1),
  // "Use what I have" — cleaned and capped by sanitizePantry
  pantry: z.array(z.string().max(60)).max(30).default([]).transform(sanitizePantry),
})

// ---------------------------------------------------------------------------
// Main handler
// ---------------------------------------------------------------------------

export async function POST(request: Request) {
  // 1. Auth
  const supabase = createClient()
  const {
    data: { session },
  } = await supabase.auth.getSession()

  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  // 2. Parse + validate request body
  let bodyRaw: unknown
  try {
    bodyRaw = await request.json()
  } catch {
    bodyRaw = {}
  }

  const parsed = RequestSchema.safeParse(bodyRaw)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid request', details: parsed.error.flatten() },
      { status: 422 }
    )
  }
  const { days, pantry } = parsed.data

  // 3. Profile, goals, safety inputs, diet rules and calorie range
  const ctx = await loadPlanContext(session.user.email!, pantry)
  if (!ctx) {
    return NextResponse.json(
      { error: 'Profile not found. Please complete your profile first.' },
      { status: 400 }
    )
  }
  const { planProfile, planGoals, profileInput, sensitiveCheck, restrictions, calorieTarget, hasMedications } = ctx

  // 4. AI → USDA → safety/diet → calorie fit, with up to 2 retries
  const MAX_RETRIES = 2
  let verifiedDays: VerifiedDayPlan[] = []
  let lastError: string | null = null

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    let rawPlan
    try {
      rawPlan = await generateMealPlan(planProfile, planGoals, days)
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'AI generation failed'
      continue
    }

    // Verify all days → meals → ingredients
    const dayResults: VerifiedDayPlan[] = await Promise.all(
      rawPlan.days.map(async (rawDay) => {
        const meals = await Promise.all(
          rawDay.meals.map((meal) => verifyMeal(meal, profileInput, restrictions))
        )
        const dayTotals = sumNutrients(meals.map((m) => m.totals))
        // Scale portions into the user's calorie range, recomputing from USDA values
        const { day, fit } = fitDayToTarget({ dayLabel: rawDay.dayLabel, meals, dayTotals }, calorieTarget)
        return { ...day, calorieFit: fit }
      })
    )

    verifiedDays = dayResults

    // Retry if more than 50% of ingredients were blocked, or a day is still
    // under the calorie floor after scaling
    const underFloor = dayResults.some((d) => d.calorieFit?.floorWarning)
    if ((blockedFraction(dayResults) > 0.5 || underFloor) && attempt < MAX_RETRIES) {
      continue
    }

    break
  }

  if (verifiedDays.length === 0) {
    return NextResponse.json(
      { error: lastError ?? 'Failed to generate a meal plan. Please try again.' },
      { status: 502 }
    )
  }

  // 5. Assemble final plan
  const disclaimers: string[] = [
    'Not medical advice. Always consult your healthcare team before making dietary changes.',
    'Nutrient totals are sourced from USDA FoodData Central and are approximate.',
  ]
  if (hasMedications) {
    disclaimers.push(
      'Some of your medications may interact with certain foods. Always check with your pharmacist before making dietary changes.'
    )
  }

  const result: VerifiedMealPlan = {
    days: verifiedDays,
    calorieTarget,
    pantry,
    sensitiveConditionWarning: sensitiveCheck.level !== 'ok'
      ? sensitiveCheck.warnings[0]
      : undefined,
    disclaimers,
  }

  return NextResponse.json({ plan: result })
}
