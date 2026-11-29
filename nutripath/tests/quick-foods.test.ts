import { describe, it, expect } from 'vitest'
import { buildQuickFoods, shortFoodName } from '@/lib/quick-foods'

const log = (fdcId: string, loggedAt: string, servingG = 100, foodName = `Food ${fdcId}`) =>
  ({ fdcId, foodName, servingG, loggedAt })

describe('buildQuickFoods', () => {
  const logs = [
    log('oats', '2026-11-20T08:00:00Z', 40),
    log('oats', '2026-11-21T08:00:00Z', 50),
    log('oats', '2026-11-22T08:00:00Z', 45),
    log('banana', '2026-11-21T10:00:00Z'),
    log('banana', '2026-11-22T10:00:00Z', 120),
    log('salmon', '2026-11-22T19:00:00Z', 150),
    log('rice', '2026-11-19T19:00:00Z', 180),
  ]

  it('ranks frequent foods by count and uses the latest serving size', () => {
    const { frequent } = buildQuickFoods(logs)
    expect(frequent.map((f) => f.fdcId)).toEqual(['oats', 'banana'])
    expect(frequent[0]).toMatchObject({ count: 3, servingG: 45 })
    expect(frequent[1].servingG).toBe(120)
  })

  it('lists other foods by recency, without repeating frequent ones', () => {
    const { recent } = buildQuickFoods(logs)
    expect(recent.map((f) => f.fdcId)).toEqual(['salmon', 'rice'])
  })

  it('respects the limit and handles no history', () => {
    expect(buildQuickFoods(logs, 1).frequent).toHaveLength(1)
    expect(buildQuickFoods([])).toEqual({ frequent: [], recent: [] })
  })
})

describe('shortFoodName', () => {
  it('keeps leading USDA description parts within the limit', () => {
    expect(shortFoodName('Oats, regular and quick, not fortified, dry')).toBe('Oats, regular and quick')
    expect(shortFoodName('Banana')).toBe('Banana')
    expect(shortFoodName('A'.repeat(50))).toHaveLength(32)
  })
})
