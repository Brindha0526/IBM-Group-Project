import { describe, it, expect } from 'vitest'
import { buildDietRestrictions, checkDietRestrictions } from '@/lib/diet-rules'

const check = (text: string, rules: string[], prefs: string[] = []) =>
  checkDietRestrictions(text, buildDietRestrictions(rules, prefs))

describe('dietary rules from onboarding', () => {
  it('vegetarian blocks meat and fish but not plant foods', () => {
    expect(check('chicken breast', ['vegetarian'])).toEqual(['vegetarian'])
    expect(check('Fish, salmon, Atlantic, raw', ['Vegetarian'])).toEqual(['Vegetarian'])
    expect(check('Soup, chicken broth', ['vegetarian'])).toEqual(['vegetarian'])
    expect(check('lentils', ['vegetarian'])).toEqual([])
    expect(check('eggplant', ['vegetarian'])).toEqual([])
    expect(check('Cheese, cheddar', ['vegetarian'])).toEqual([])
  })

  it('vegan also blocks dairy, eggs and honey — but not plant milks', () => {
    expect(check('Greek yogurt', ['vegan'])).toEqual(['vegan'])
    expect(check('egg', ['vegan'])).toEqual(['vegan'])
    expect(check('honey', ['vegan'])).toEqual(['vegan'])
    expect(check('almond milk', ['vegan'])).toEqual([])
    expect(check('coconut milk', ['plant-based'])).toEqual([])
    expect(check('butternut squash', ['vegan'])).toEqual([])
  })

  it('halal blocks pork and alcohol; kosher blocks pork and shellfish', () => {
    expect(check('bacon', ['halal'])).toEqual(['halal'])
    expect(check('white wine', ['Halal'])).toEqual(['Halal'])
    expect(check('chicken thigh', ['halal'])).toEqual([])
    expect(check('ginger', ['halal'])).toEqual([])
    expect(check('shrimp', ['kosher'])).toEqual(['kosher'])
    expect(check('Pork, fresh, loin', ['kosher'])).toEqual(['kosher'])
  })

  it('handles "no X" preferences, including custom foods', () => {
    expect(check('Mushrooms, white, raw', [], ['no mushrooms'])).toEqual(['no mushrooms'])
    expect(check('mushroom', [], ['avoid mushrooms'])).toEqual(['avoid mushrooms'])
    expect(check('beef mince', [], ['No red meat'])).toEqual(['No red meat'])
    expect(check('chicken', [], ['no red meat'])).toEqual([])
    expect(check('Cheese, mozzarella', [], ['dairy-free'])).toEqual(['dairy-free'])
  })

  it('ignores USDA "without X" phrases and preferences it cannot enforce', () => {
    expect(check('Beans, black, cooked, boiled, without salt', [], ['no salt'])).toEqual([])
    expect(check('Salt, table', [], ['no salt'])).toEqual(['no salt'])
    expect(buildDietRestrictions(['prefer local'], ['prefer spicy', 'love curry'])).toEqual([])
  })
})
