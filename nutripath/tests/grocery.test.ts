import { describe, it, expect } from 'vitest'
import {
  buildShoppingList, formatAmount, formatShoppingList, grocerySection, ingredientKey,
  mealToGroceryItems, mergeGroceryItems, type GroceryItem,
} from '@/lib/grocery'
import type { VerifiedMeal } from '@/types/meal-plan'

const item = (name: string, servingG: number, mealName = 'Meal', dayLabel = 'Day 1'): GroceryItem =>
  ({ name, servingG, mealName, dayLabel })

describe('grocerySection', () => {
  it.each([
    ['spinach', 'Produce'],
    ['red bell pepper', 'Produce'],
    ['black pepper', 'Pantry & spices'],
    ['chicken breast', 'Meat, fish & eggs'],
    ['chicken broth', 'Pantry & spices'],
    ['eggs', 'Meat, fish & eggs'],
    ['eggplant', 'Produce'],
    ['almond milk', 'Dairy & alternatives'],
    ['almonds', 'Beans, nuts & seeds'],
    ['peanut butter', 'Beans, nuts & seeds'],
    ['Greek yogurt', 'Dairy & alternatives'],
    ['brown rice', 'Grains, bread & pasta'],
    ['corn tortillas', 'Grains, bread & pasta'],
    ['olive oil', 'Pantry & spices'],
    ['frozen peas', 'Frozen'],
    ['green beans', 'Produce'],
    ['chickpeas, canned', 'Beans, nuts & seeds'],
    ['butternut squash', 'Produce'],
    ['xanthan gum', 'Other'],
  ])('%s → %s', (name, section) => {
    expect(grocerySection(name)).toBe(section)
  })
})

describe('buildShoppingList', () => {
  it('combines the same ingredient across meals and days, by section', () => {
    const sections = buildShoppingList([
      item('Brown rice', 150, 'Lunch bowl', 'Day 1'),
      item('brown rice', 180, 'Dinner', 'Day 2'),
      item('Tomatoes', 100, 'Lunch bowl', 'Day 1'),
      item('tomato', 50, 'Dinner', 'Day 2'),
      item('olive oil', 10),
    ])
    expect(sections.map((s) => s.section)).toEqual(['Produce', 'Grains, bread & pasta', 'Pantry & spices'])
    const rice = sections[1].items[0]
    expect(rice).toMatchObject({ name: 'Brown rice', totalG: 330, meals: ['Lunch bowl', 'Dinner'], days: ['Day 1', 'Day 2'] })
    expect(sections[0].items[0].totalG).toBe(150)
  })

  it('treats simple plurals as the same item', () => {
    expect(ingredientKey('Tomatoes')).toBe(ingredientKey('tomato'))
    expect(ingredientKey('berries')).toBe('berry')
    expect(ingredientKey('hummus')).toBe('hummus')
  })
})

describe('export + amounts', () => {
  it('formats grams and kilos', () => {
    expect(formatAmount(450)).toBe('450 g')
    expect(formatAmount(1240)).toBe('1.2 kg')
  })

  it('leaves checked-off items out of the text', () => {
    const sections = buildShoppingList([item('spinach', 80), item('olive oil', 10)])
    const text = formatShoppingList(sections, new Set([ingredientKey('olive oil')]))
    expect(text).toContain('- spinach — 80 g')
    expect(text).not.toContain('olive oil')
    expect(text).not.toContain('PANTRY')
  })
})

describe('meal → grocery items', () => {
  const meal = {
    name: 'Stir fry', mealType: 'dinner', totals: {} as never, hasWarnings: false,
    ingredients: [{ name: 'tofu', servingG: 120 }] as never,
    unverifiedIngredients: [
      { name: 'bok choy', servingG: 80, reason: 'USDA data not found', kind: 'no-data' },
      { name: 'shrimp', servingG: 60, reason: 'Safety check: contains crustacean shellfish', kind: 'safety' },
      { name: 'chicken', servingG: 100, reason: "Doesn't fit your food preferences (vegetarian)", kind: 'diet' },
    ],
  } as VerifiedMeal

  it('never adds ingredients removed for allergies or diet', () => {
    expect(mealToGroceryItems(meal, 'Day 1').map((i) => i.name)).toEqual(['tofu', 'bok choy'])
  })

  it('replaces an earlier copy of the same meal instead of duplicating it', () => {
    const first = mealToGroceryItems(meal, 'Day 1')
    const merged = mergeGroceryItems(mergeGroceryItems([], first), first)
    expect(merged).toHaveLength(2)
  })
})
