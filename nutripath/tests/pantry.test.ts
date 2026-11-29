import { describe, it, expect } from 'vitest'
import { isPantryItem, parsePantryInput, sanitizePantry, MAX_PANTRY_ITEMS } from '@/lib/pantry'

describe('parsePantryInput', () => {
  it('splits on commas, new lines and semicolons, and cleans entries', () => {
    expect(parsePantryInput('Rice, canned chickpeas\nSpinach; 2 eggs')).toEqual(['rice', 'canned chickpeas', 'spinach', 'eggs'])
  })

  it('drops duplicates (including plurals), junk and over-long entries; caps the list', () => {
    expect(parsePantryInput('tomato, Tomatoes, x, ' + 'a'.repeat(50))).toEqual(['tomato'])
    const many = Array.from({ length: 30 }, (_, i) => `food${String.fromCharCode(97 + (i % 26))}${i}`)
    expect(sanitizePantry(many).length).toBeLessThanOrEqual(MAX_PANTRY_ITEMS)
  })
})

describe('isPantryItem', () => {
  const pantry = ['rice', 'chickpeas', 'olive oil']
  it('matches plan ingredients that contain every word of a pantry item', () => {
    expect(isPantryItem('brown rice', pantry)).toBe(true)
    expect(isPantryItem('Chickpeas, canned', pantry)).toBe(true)
    expect(isPantryItem('chickpea', pantry)).toBe(true)
    expect(isPantryItem('extra virgin olive oil', pantry)).toBe(true)
  })

  it('does not match partial words or other foods', () => {
    expect(isPantryItem('licorice', pantry)).toBe(false)
    expect(isPantryItem('olives', pantry)).toBe(false)
    expect(isPantryItem('spinach', [])).toBe(false)
  })
})
