import { describe, it, expect } from 'vitest'
import { resolveCalorieTarget, fitDayToTarget, MAX_SCALE, MIN_SCALE } from '@/lib/meal-calories'
import { CALORIE_FLOOR } from '@/lib/safety'
import type { VerifiedDayPlan, VerifiedIngredient, VerifiedMeal } from '@/types/meal-plan'

function ing(name: string, servingG: number, calories: number, proteinG = 0): VerifiedIngredient {
  return {
    name, fdcId: name, servingG, usdaDescription: name, safetyLevel: 'ok', safetyWarnings: [],
    nutrients: { calories, proteinG, carbsG: 0, fatG: 0, fiberG: 0, sodiumMg: 0, ironMg: 0, calciumMg: 0 },
  }
}

function day(mealsKcal: number[][]): VerifiedDayPlan {
  const meals: VerifiedMeal[] = mealsKcal.map((kcals, i) => {
    const ingredients = kcals.map((k, j) => ing(`food${i}-${j}`, 100, k, 10))
    const total = kcals.reduce((a, b) => a + b, 0)
    return {
      name: `Meal ${i}`, mealType: 'lunch', ingredients, unverifiedIngredients: [], hasWarnings: false,
      totals: { calories: total, proteinG: 10 * kcals.length, carbsG: 0, fatG: 0, fiberG: 0, sodiumMg: 0, ironMg: 0, calciumMg: 0 },
    }
  })
  const kcal = meals.reduce((a, m) => a + m.totals.calories, 0)
  const protein = meals.reduce((a, m) => a + m.totals.proteinG, 0)
  return {
    dayLabel: 'Day 1', meals,
    dayTotals: { calories: kcal, proteinG: protein, carbsG: 0, fatG: 0, fiberG: 0, sodiumMg: 0, ironMg: 0, calciumMg: 0 },
  }
}

describe('resolveCalorieTarget', () => {
  it('uses the calories goal first, then the onboarding target, then 2000', () => {
    expect(resolveCalorieTarget({ calorieGoal: { targetMin: 2300, targetMax: 2500 }, caloricGoalKcal: 1800, generalOnly: false }))
      .toEqual({ targetKcal: 2400, rangeMin: 2300, rangeMax: 2500, source: 'goal' })
    expect(resolveCalorieTarget({ caloricGoalKcal: 1800, generalOnly: false }))
      .toEqual({ targetKcal: 1800, rangeMin: 1620, rangeMax: 1980, source: 'profile' })
    expect(resolveCalorieTarget({ generalOnly: false }).source).toBe('general')
  })

  it('gives general-only users the general reference, never a personal target', () => {
    const t = resolveCalorieTarget({ caloricGoalKcal: 1500, generalOnly: true })
    expect(t).toMatchObject({ targetKcal: 2000, source: 'general' })
  })

  it('never goes below the calorie floor', () => {
    const t = resolveCalorieTarget({ caloricGoalKcal: 900, generalOnly: false })
    expect(t.targetKcal).toBe(CALORIE_FLOOR)
    expect(t.rangeMin).toBeGreaterThanOrEqual(CALORIE_FLOOR)
    const g = resolveCalorieTarget({ calorieGoal: { targetMin: 800, targetMax: 1000 }, generalOnly: false })
    expect(g.rangeMin).toBeGreaterThanOrEqual(CALORIE_FLOOR)
  })
})

describe('fitDayToTarget', () => {
  const target = { targetKcal: 2000, rangeMin: 1800, rangeMax: 2200, source: 'profile' as const }

  it('leaves a day that is already in range untouched', () => {
    const d = day([[500, 500], [500, 500]])
    const { day: out, fit } = fitDayToTarget(d, target)
    expect(fit).toEqual({ status: 'in-range', scale: 1, floorWarning: undefined })
    expect(out).toEqual(d)
  })

  it('scales a low day up to the target and recomputes every nutrient from the same foods', () => {
    const d = day([[400, 400], [400, 400]]) // 1600
    const { day: out, fit } = fitDayToTarget(d, target)
    expect(fit.status).toBe('in-range')
    expect(fit.scale).toBe(1.25)
    expect(out.dayTotals.calories).toBe(2000)
    expect(out.meals[0].ingredients[0].servingG).toBe(125)
    expect(out.dayTotals.proteinG).toBe(50) // 40 g × 1.25
  })

  it('scales a high day down', () => {
    const { day: out, fit } = fitDayToTarget(day([[700, 700], [700, 700]]), target) // 2800
    expect(fit.status).toBe('in-range')
    expect(out.dayTotals.calories).toBeGreaterThanOrEqual(1800 * 0.98)
    expect(out.dayTotals.calories).toBeLessThanOrEqual(2200 * 1.02)
  })

  it('clamps scaling so portions stay realistic, and flags days still under the floor', () => {
    const { day: out, fit } = fitDayToTarget(day([[200, 200]]), target) // 400 kcal
    expect(fit.scale).toBe(MAX_SCALE)
    expect(fit.status).toBe('below')
    expect(out.dayTotals.calories).toBe(640)
    expect(fit.floorWarning).toBeTruthy()

    const big = fitDayToTarget(day([[3000, 3000]]), target) // 6000 kcal
    expect(big.fit.scale).toBe(MIN_SCALE)
    expect(big.fit.status).toBe('above')
  })

  it('does nothing when a day has no calorie data', () => {
    const { fit } = fitDayToTarget(day([[0]]), target)
    expect(fit.status).toBe('unknown')
  })
})
