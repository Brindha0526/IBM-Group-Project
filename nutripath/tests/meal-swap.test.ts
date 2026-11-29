import { describe, it, expect } from 'vitest'
import { parseReplacementMeal } from '@/lib/ai'
import { dayCalorieFit, replaceMealInDay, scaleMealToKcal } from '@/lib/meal-calories'
import type { VerifiedDayPlan, VerifiedMeal } from '@/types/meal-plan'

function meal(name: string, kcal: number, grams = 100): VerifiedMeal {
  return {
    name, mealType: 'lunch', unverifiedIngredients: [], hasWarnings: false,
    ingredients: [{
      name: `${name} food`, fdcId: name, servingG: grams, usdaDescription: name, safetyLevel: 'ok', safetyWarnings: [],
      nutrients: { calories: kcal, proteinG: 20, carbsG: 0, fatG: 0, fiberG: 0, sodiumMg: 0, ironMg: 0, calciumMg: 0 },
    }],
    totals: { calories: kcal, proteinG: 20, carbsG: 0, fatG: 0, fiberG: 0, sodiumMg: 0, ironMg: 0, calciumMg: 0 },
  }
}

const target = { targetKcal: 2000, rangeMin: 1800, rangeMax: 2200, source: 'profile' as const }

describe('parseReplacementMeal', () => {
  it('parses a single meal and forces the requested meal type', () => {
    const m = parseReplacementMeal('{"name":"Lentil soup","mealType":"dinner","ingredients":[{"name":"lentils","servingG":150}]}', 'lunch')
    expect(m).toEqual({ name: 'Lentil soup', mealType: 'lunch', ingredients: [{ name: 'lentils', servingG: 150 }] })
  })

  it('accepts a wrapped meal or a one-meal plan', () => {
    expect(parseReplacementMeal('{"meal":{"name":"A","ingredients":[{"name":"rice","servingG":100}]}}', 'snack').name).toBe('A')
    expect(parseReplacementMeal('{"days":[{"meals":[{"name":"B","ingredients":[{"name":"oats","servingG":40}]}]}]}', 'breakfast').name).toBe('B')
  })

  it('rejects bad output', () => {
    expect(() => parseReplacementMeal('not json', 'lunch')).toThrow()
    expect(() => parseReplacementMeal('{"name":"Empty","ingredients":[]}', 'lunch')).toThrow()
  })
})

describe('scaleMealToKcal', () => {
  it('scales the new meal to the calories of the one it replaces, within limits', () => {
    expect(scaleMealToKcal(meal('x', 400), 600).totals.calories).toBe(600)
    expect(scaleMealToKcal(meal('x', 400), 600).ingredients[0].servingG).toBe(150)
    expect(scaleMealToKcal(meal('x', 400), 2000).totals.calories).toBe(640) // capped at 1.6x
    expect(scaleMealToKcal(meal('x', 400), 410)).toEqual(meal('x', 400)) // close enough: unchanged
  })
})

describe('replaceMealInDay', () => {
  it('swaps the meal and recomputes day totals and fit without touching other meals', () => {
    const day: VerifiedDayPlan = {
      dayLabel: 'Day 1',
      meals: [meal('a', 900), meal('b', 1000)],
      dayTotals: { calories: 1900, proteinG: 40, carbsG: 0, fatG: 0, fiberG: 0, sodiumMg: 0, ironMg: 0, calciumMg: 0 },
      calorieFit: { status: 'in-range', scale: 1 },
    }
    const out = replaceMealInDay(day, 1, meal('c', 500), target)
    expect(out.meals.map((m) => m.name)).toEqual(['a', 'c'])
    expect(out.meals[0]).toBe(day.meals[0])
    expect(out.dayTotals.calories).toBe(1400)
    expect(out.calorieFit?.status).toBe('below')
  })
})

describe('dayCalorieFit', () => {
  it('classifies against the range and flags days under the floor', () => {
    expect(dayCalorieFit(2000, target).status).toBe('in-range')
    expect(dayCalorieFit(2400, target).status).toBe('above')
    expect(dayCalorieFit(1000, target)).toMatchObject({ status: 'below', floorWarning: expect.any(String) })
    expect(dayCalorieFit(0, target).status).toBe('unknown')
  })
})
