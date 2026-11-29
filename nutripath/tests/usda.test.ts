import { describe, it, expect } from 'vitest'
import { simplifyIngredientName } from '@/lib/usda'
import { isSafetyRemoval } from '@/types/meal-plan'

describe('simplifyIngredientName', () => {
  it('strips preparation and size words for a fallback USDA search', () => {
    expect(simplifyIngredientName('Fresh chopped cilantro')).toBe('cilantro')
    expect(simplifyIngredientName('boneless skinless chicken thighs')).toBe('chicken thighs')
    expect(simplifyIngredientName('extra virgin olive oil')).toBe('olive oil')
    expect(simplifyIngredientName('tomatoes (diced, canned)')).toBe('tomatoes')
  })

  it('returns null when nothing would change or nothing is left', () => {
    expect(simplifyIngredientName('brown rice')).toBeNull()
    expect(simplifyIngredientName('fresh')).toBeNull()
  })
})

describe('isSafetyRemoval', () => {
  it('tells safety removals apart from missing USDA data', () => {
    expect(isSafetyRemoval({ name: 'shrimp', servingG: 50, reason: 'x', kind: 'safety' })).toBe(true)
    expect(isSafetyRemoval({ name: 'kale', servingG: 50, reason: 'USDA data not found', kind: 'no-data' })).toBe(false)
    // plans saved before `kind` existed
    expect(isSafetyRemoval({ name: 'shrimp', servingG: 50, reason: 'Safety check: contains crustacean shellfish' })).toBe(true)
  })
})
