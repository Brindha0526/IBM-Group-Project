// app/api/ai/meal-plan/swap/route.ts
// POST /api/ai/meal-plan/swap — replace one meal in a plan.
//
// Same pipeline as a full plan, for a single meal: Claude suggests names +
// grams, every ingredient is checked against USDA and the safety + diet rules
// (lib/meal-verify.ts), and the new meal is scaled to about the calories of
// the meal it replaces so the day stays in the user's range.

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { generateReplacementMeal } from '@/lib/ai'
import { loadPlanContext } from '@/lib/meal-plan-context'
import { verifyMeal } from '@/lib/meal-verify'
import { scaleMealToKcal } from '@/lib/meal-calories'
import { sanitizePantry } from '@/lib/pantry'
import type { VerifiedMeal } from '@/types/meal-plan'

const RequestSchema = z.object({
  mealType: z.enum(['breakfast', 'lunch', 'dinner', 'snack']),
  mealName: z.string().trim().min(1).max(120),
  otherMealNames: z.array(z.string().trim().max(120)).max(8).default([]),
  // Calories of the meal being replaced (from USDA data on the client); bounded
  targetKcal: z.number().min(50).max(2500).optional(),
  pantry: z.array(z.string().max(60)).max(30).default([]).transform(sanitizePantry),
})

const MAX_ATTEMPTS = 3

export async function POST(request: Request) {
  const supabase = createClient()
  const {
    data: { session },
  } = await supabase.auth.getSession()
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  let bodyRaw: unknown
  try {
    bodyRaw = await request.json()
  } catch {
    bodyRaw = {}
  }
  const parsed = RequestSchema.safeParse(bodyRaw)
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid request' }, { status: 422 })
  }
  const { mealType, mealName, otherMealNames, targetKcal, pantry } = parsed.data

  const ctx = await loadPlanContext(session.user.email!, pantry)
  if (!ctx) {
    return NextResponse.json({ error: 'Profile not found. Please complete your profile first.' }, { status: 400 })
  }

  const avoid = [mealName, ...otherMealNames].map((n) => n.toLowerCase())
  let best: VerifiedMeal | null = null
  let lastError: string | null = null

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const raw = await generateReplacementMeal(ctx.planProfile, ctx.planGoals, {
        mealType,
        currentMealName: mealName,
        otherMealNames,
        targetKcal,
      })
      if (avoid.includes(raw.name.toLowerCase())) continue // same meal again

      const meal = await verifyMeal(raw, ctx.profileInput, ctx.restrictions)
      const total = meal.ingredients.length + meal.unverifiedIngredients.length
      const removed = meal.unverifiedIngredients.filter((u) => u.kind === 'safety' || u.kind === 'diet').length
      if (meal.ingredients.length === 0 || (total > 0 && removed / total > 0.5)) {
        best = best ?? (meal.ingredients.length > 0 ? meal : null)
        continue
      }
      best = meal
      break
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'AI generation failed'
    }
  }

  if (!best) {
    console.error('meal swap failed', lastError)
    return NextResponse.json(
      { error: "We couldn't find a different meal that fits your profile. Please try again." },
      { status: 502 }
    )
  }

  return NextResponse.json({ meal: targetKcal ? scaleMealToKcal(best, targetKcal) : best })
}
