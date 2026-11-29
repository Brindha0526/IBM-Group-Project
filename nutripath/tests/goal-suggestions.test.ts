import { describe, it, expect } from 'vitest'
import { suggestFoodsForGoals } from '@/lib/goal-suggestions'
import { buildDietRestrictions } from '@/lib/diet-rules'
import type { GoalWeekStats } from '@/lib/summary'
import type { SeedFood } from '@/types/foods'

const food = (name: string, iron: number, tags: string[] = [], allergenFlags: string[] = []): SeedFood => ({
  fdcId: name, name, cuisineTags: tags, allergenFlags,
  nutrientHighlights: [{ name: 'Iron', nutrientKey: 'Iron, Fe', value: iron, unit: 'mg' }],
})

const FOODS: SeedFood[] = [
  food('Beef liver', 6.5, ['American']),
  food('Red lentils (raw)', 7.5, ['Indian']),
  food('Spinach (raw)', 2.7, ['Mediterranean']),
  food('Tofu, firm', 5.4, ['East Asian'], ['soybeans']),
  food('Sardines, canned', 2.9, ['Mediterranean'], ['fish']),
  food('Kidney beans', 8.2, ['Caribbean']),
]

const stat = (nutrient: string, daysMet: number, daysLogged: number, min: number | null = 18, max: number | null = null): GoalWeekStats => ({
  goal: { nutrient, targetMin: min, targetMax: max, unit: 'mg', source: 'DGA_DEFAULT' } as never,
  average: null, daysMet, daysLogged,
})

const profile = (over: Partial<{ allergens: string[]; cuisines: string[]; rules: string[] }> = {}) => ({
  allergens: over.allergens ?? [],
  cuisines: over.cuisines ?? [],
  restrictions: buildDietRestrictions(over.rules ?? [], []),
})

describe('suggestFoodsForGoals', () => {
  it('suggests foods rich in the nutrient for goals met on under half of logged days', () => {
    const [s] = suggestFoodsForGoals([stat('iron', 1, 5)], FOODS, profile())
    expect(s).toMatchObject({ nutrientName: 'iron', daysMet: 1, daysLogged: 5 })
    expect(s.foods.map((f) => f.name)).toEqual(['Kidney beans', 'Red lentils (raw)', 'Beef liver', 'Tofu, firm'])
    expect(s.foods[0].amountText).toBe('8.2 mg per 100 g')
  })

  it('puts foods from the user’s cuisines first', () => {
    const [s] = suggestFoodsForGoals([stat('iron', 0, 3)], FOODS, profile({ cuisines: ['mediterranean'] }))
    expect(s.foods.slice(0, 2).map((f) => f.name)).toEqual(['Sardines, canned', 'Spinach (raw)'])
    expect(s.foods[0].cuisineMatch).toBe(true)
  })

  it('never suggests allergens or foods that break dietary rules', () => {
    const [s] = suggestFoodsForGoals([stat('iron', 0, 3)], FOODS, profile({ allergens: ['soybeans', 'fish'], rules: ['vegetarian'] }))
    const names = s.foods.map((f) => f.name)
    expect(names).not.toContain('Tofu, firm')
    expect(names).not.toContain('Sardines, canned')
    expect(names).not.toContain('Beef liver')
  })

  it('skips goals that are going well, limit goals, calories and days with no logs', () => {
    expect(suggestFoodsForGoals([stat('iron', 3, 5)], FOODS, profile())).toEqual([])
    expect(suggestFoodsForGoals([stat('sodium', 0, 5, null, 2300)], FOODS, profile())).toEqual([])
    expect(suggestFoodsForGoals([stat('calories', 0, 5, 1800, 2200)], FOODS, profile())).toEqual([])
    expect(suggestFoodsForGoals([stat('iron', 0, 0)], FOODS, profile())).toEqual([])
  })
})
