import { describe, it, expect } from 'vitest'
import { parseFoodBreakdown, MAX_BREAKDOWN_INGREDIENTS } from '@/lib/ai'
import { pickBestUsdaMatch } from '@/lib/meal-prefill'

describe('parseFoodBreakdown', () => {
  it('parses names and grams, ignoring any fenced markdown', () => {
    const raw = '```json\n{"mealName":"Chickpea curry","ingredients":[{"name":"chickpeas, canned","servingG":150},{"name":"onion","servingG":60}]}\n```'
    expect(parseFoodBreakdown(raw, 'chickpea curry')).toEqual({
      mealName: 'Chickpea curry',
      ingredients: [
        { name: 'chickpeas, canned', servingG: 150 },
        { name: 'onion', servingG: 60 },
      ],
    })
  })

  it('drops invalid entries, clamps grams and caps the ingredient count', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ name: `food ${i}`, servingG: 50 }))
    const raw = JSON.stringify({
      ingredients: [{ name: '', servingG: 10 }, { name: 'rice', servingG: -5 }, { name: 'oil', servingG: 5000 }, ...many],
    })
    const out = parseFoodBreakdown(raw, 'my dinner')
    expect(out.mealName).toBe('my dinner')
    expect(out.ingredients[0]).toEqual({ name: 'oil', servingG: 1000 })
    expect(out.ingredients).toHaveLength(MAX_BREAKDOWN_INGREDIENTS)
  })

  it('never carries nutrition numbers through, even if the model adds them', () => {
    const raw = '{"ingredients":[{"name":"rice","servingG":150,"calories":200}]}'
    expect(parseFoodBreakdown(raw, 'x').ingredients).toEqual([{ name: 'rice', servingG: 150 }])
  })

  it('throws on non-JSON or a missing ingredients array', () => {
    expect(() => parseFoodBreakdown('Sure! Here you go', 'x')).toThrow()
    expect(() => parseFoodBreakdown('{"mealName":"x"}', 'x')).toThrow()
  })
})

describe('pickBestUsdaMatch', () => {
  it('prefers Foundation / SR Legacy over survey foods', () => {
    const results = [
      { fdcId: '1', description: 'Chickpea curry', dataType: 'Survey (FNDDS)' },
      { fdcId: '2', description: 'Chickpeas, canned', dataType: 'SR Legacy' },
    ]
    expect(pickBestUsdaMatch(results)?.fdcId).toBe('2')
    expect(pickBestUsdaMatch([results[0]])?.fdcId).toBe('1')
    expect(pickBestUsdaMatch([])).toBeNull()
  })
})
