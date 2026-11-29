// app/api/ai/food-breakdown/route.ts
// POST /api/ai/food-breakdown  { text: "chickpea curry" }
//
// For dishes USDA doesn't list. Claude breaks the description into common
// ingredients + typical grams (names and grams only, no nutrition numbers);
// each ingredient is then matched to a USDA food. Nothing is logged here —
// the client shows the result for the user to edit and confirm, and each item
// is logged through POST /api/log so the USDA lookup and safety rules run.

import { NextResponse } from 'next/server'
import { z } from 'zod'
import Anthropic from '@anthropic-ai/sdk'
import { createClient } from '@/lib/supabase/server'
import { breakDownFood } from '@/lib/ai'
import { searchFoods } from '@/lib/usda'
import { pickBestUsdaMatch } from '@/lib/meal-prefill'
import type { MealPrefill } from '@/lib/meal-prefill'

const RequestSchema = z.object({
  text: z.string().trim().min(2).max(200),
})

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
    return NextResponse.json({ error: 'Describe the food in 2–200 characters.' }, { status: 422 })
  }
  const { text } = parsed.data

  let breakdown
  try {
    breakdown = await breakDownFood(text)
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) {
      return NextResponse.json({ error: 'The AI is busy right now. Please try again in a minute.' }, { status: 429 })
    }
    if (err instanceof Anthropic.AuthenticationError) {
      console.error('food-breakdown: invalid ANTHROPIC_API_KEY')
      return NextResponse.json({ error: 'AI breakdown is not configured.' }, { status: 503 })
    }
    console.error('food-breakdown failed', err)
    const message = err instanceof Error && !(err instanceof Anthropic.APIError)
      ? err.message
      : 'Could not break this food down. Try searching for its ingredients instead.'
    return NextResponse.json({ error: message }, { status: 502 })
  }

  if (breakdown.ingredients.length === 0) {
    return NextResponse.json(
      { error: "We couldn't recognise that as a food. Try describing it differently." },
      { status: 422 }
    )
  }

  // Match each ingredient to a USDA food (in parallel)
  const matches = await Promise.all(
    breakdown.ingredients.map(async (ing) => ({ ing, match: pickBestUsdaMatch(await searchFoods(ing.name)) }))
  )

  const prefill: MealPrefill = {
    mealName: breakdown.mealName,
    dayLabel: '',
    source: 'ai',
    items: [],
    skipped: [],
  }
  for (const { ing, match } of matches) {
    if (match) {
      prefill.items.push({
        fdcId: match.fdcId,
        foodName: match.description,
        ingredientName: ing.name,
        servingG: ing.servingG,
      })
    } else {
      prefill.skipped.push({ name: ing.name, servingG: ing.servingG, reason: 'USDA data not found' })
    }
  }

  return NextResponse.json({ prefill })
}
