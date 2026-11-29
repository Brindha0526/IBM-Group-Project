// lib/grocery.ts
// Shopping list built from meal-plan ingredients: storage helpers, combining
// the same ingredient across meals/days, grouping by store section, and a
// plain-text export. Pure functions are tested in tests/grocery.test.ts.

import { isSafetyRemoval, type VerifiedMeal } from '@/types/meal-plan'

export const GROCERY_STORAGE_KEY = 'nutripath_grocery_items'
export const GROCERY_CHECKED_KEY = 'nutripath_grocery_checked'
/** Fired on window whenever the stored list changes, so buttons can refresh. */
export const GROCERY_CHANGED_EVENT = 'nutripath:grocery-changed'

/** One ingredient from one meal, as stored. */
export interface GroceryItem {
  name: string
  servingG: number
  mealName: string
  dayLabel: string
}

// ─── Storage (browser only) ───────────────────────────────────────────────────

function isGroceryItem(v: unknown): v is GroceryItem {
  const o = v as Record<string, unknown>
  return (
    !!o && typeof o.name === 'string' && typeof o.servingG === 'number' &&
    typeof o.mealName === 'string' && typeof o.dayLabel === 'string'
  )
}

export function loadGroceryItems(): GroceryItem[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(GROCERY_STORAGE_KEY) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter(isGroceryItem) : []
  } catch {
    return []
  }
}

export function saveGroceryItems(items: GroceryItem[]): void {
  try {
    localStorage.setItem(GROCERY_STORAGE_KEY, JSON.stringify(items))
    window.dispatchEvent(new Event(GROCERY_CHANGED_EVENT))
  } catch { /* storage full or blocked — ignore */ }
}

export function loadCheckedKeys(): Set<string> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(GROCERY_CHECKED_KEY) ?? '[]')
    return new Set(Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === 'string') : [])
  } catch {
    return new Set()
  }
}

export function saveCheckedKeys(keys: Set<string>): void {
  try {
    localStorage.setItem(GROCERY_CHECKED_KEY, JSON.stringify(Array.from(keys)))
  } catch { /* ignore */ }
}

/**
 * Grocery items for a meal: verified ingredients plus ones USDA had no data
 * for — but never ingredients removed for the user's allergies or diet.
 */
export function mealToGroceryItems(meal: VerifiedMeal, dayLabel: string): GroceryItem[] {
  return [
    ...meal.ingredients.map((i) => ({ name: i.name, servingG: i.servingG })),
    ...meal.unverifiedIngredients.filter((u) => !isSafetyRemoval(u)).map((u) => ({ name: u.name, servingG: u.servingG })),
  ].map((i) => ({ ...i, mealName: meal.name, dayLabel }))
}

/** Adds items, replacing any earlier copy of the same meal on the same day. */
export function mergeGroceryItems(existing: GroceryItem[], added: GroceryItem[]): GroceryItem[] {
  const replaced = new Set(added.map((a) => `${a.dayLabel}__${a.mealName}`))
  return [...existing.filter((e) => !replaced.has(`${e.dayLabel}__${e.mealName}`)), ...added]
}

export function isMealInList(existing: GroceryItem[], mealName: string, dayLabel: string): boolean {
  return existing.some((e) => e.mealName === mealName && e.dayLabel === dayLabel)
}

// ─── Combining + sections ─────────────────────────────────────────────────────

/** Key that treats "Tomatoes" and "tomato" as the same ingredient. */
export function ingredientKey(name: string): string {
  const n = name.trim().toLowerCase().replace(/\s+/g, ' ')
  const words = n.split(' ')
  const last = words[words.length - 1]
  let singular = last
  if (last.endsWith('ies') && last.length > 4) singular = last.slice(0, -3) + 'y'
  else if (last.endsWith('oes') && last.length > 4) singular = last.slice(0, -2)
  else if (last.endsWith('s') && !/(ss|us|is)$/.test(last) && last.length > 3) singular = last.slice(0, -1)
  words[words.length - 1] = singular
  return words.join(' ')
}

export const GROCERY_SECTIONS = [
  'Produce',
  'Meat, fish & eggs',
  'Dairy & alternatives',
  'Beans, nuts & seeds',
  'Grains, bread & pasta',
  'Pantry & spices',
  'Frozen',
  'Other',
] as const
export type GrocerySection = (typeof GROCERY_SECTIONS)[number]

// Checked in this order, so "almond milk" lands in dairy alternatives before
// "almond" puts it in nuts, and "frozen peas" in Frozen before Produce.
const SECTION_KEYWORDS: [GrocerySection, string[]][] = [
  ['Frozen', ['frozen']],
  ['Dairy & alternatives', [
    'milk', 'yogurt', 'yoghurt', 'cheese', 'butter', 'cream', 'kefir', 'paneer', 'ghee', 'feta',
    'mozzarella', 'cheddar', 'parmesan', 'ricotta', 'cottage', 'labneh',
  ]],
  ['Meat, fish & eggs', [
    'chicken', 'beef', 'pork', 'lamb', 'turkey', 'goat', 'mutton', 'duck', 'veal', 'bacon', 'ham',
    'sausage', 'mince', 'steak', 'fish', 'salmon', 'tuna', 'cod', 'tilapia', 'sardine', 'mackerel',
    'trout', 'shrimp', 'prawn', 'crab', 'lobster', 'egg', 'tofu', 'tempeh', 'seitan',
  ]],
  ['Beans, nuts & seeds', [
    'bean', 'lentil', 'chickpea', 'pea', 'dal', 'dhal', 'hummus', 'almond', 'walnut', 'cashew',
    'peanut', 'pistachio', 'pecan', 'hazelnut', 'nut', 'seed', 'chia', 'flax', 'tahini', 'edamame',
  ]],
  ['Grains, bread & pasta', [
    'rice', 'oat', 'quinoa', 'barley', 'bulgur', 'couscous', 'farro', 'millet', 'buckwheat', 'bread',
    'tortilla', 'pita', 'naan', 'roti', 'chapati', 'bagel', 'pasta', 'spaghetti', 'noodle',
    'macaroni', 'cereal', 'granola', 'flour', 'cracker', 'polenta', 'cornmeal', 'grits',
  ]],
  ['Pantry & spices', [
    'oil', 'vinegar', 'salt', 'spice', 'cumin', 'turmeric', 'paprika', 'cinnamon',
    'oregano', 'basil', 'thyme', 'curry', 'masala', 'chili', 'chilli', 'sauce', 'paste', 'stock',
    'broth', 'honey', 'syrup', 'sugar', 'jam', 'mustard', 'ketchup', 'mayonnaise', 'soy', 'miso',
    'canned', 'coconut milk', 'baking', 'yeast', 'cocoa', 'vanilla', 'tea', 'coffee', 'raisin',
    'date', 'dried',
  ]],
  ['Produce', [
    'apple', 'banana', 'orange', 'berry', 'berries', 'grape', 'lemon', 'lime', 'mango', 'pear',
    'peach', 'plum', 'melon', 'kiwi', 'pineapple', 'avocado', 'tomato', 'onion', 'garlic', 'ginger',
    'potato', 'carrot', 'spinach', 'kale', 'lettuce', 'cabbage', 'broccoli', 'cauliflower',
    'pepper', 'cucumber', 'zucchini', 'courgette', 'squash', 'pumpkin', 'eggplant', 'aubergine',
    'mushroom', 'celery', 'leek', 'okra', 'beet', 'radish', 'corn', 'greens', 'herb', 'cilantro',
    'coriander', 'parsley', 'mint', 'scallion', 'chard', 'arugula', 'asparagus', 'plantain', 'yam',
    'cassava', 'fruit', 'vegetable', 'salad',
  ]],
]

/** Phrases checked before the keyword list (multi-word foods that would mis-file). */
const SECTION_OVERRIDES: [RegExp, GrocerySection][] = [
  [/\b(almond|soy|oat|rice|coconut|cashew)\s+(milk|yogurt|yoghurt)\b/, 'Dairy & alternatives'],
  [/\bpeanut butter|almond butter|nut butter\b/, 'Beans, nuts & seeds'],
  [/\b(bell|sweet)\s+peppers?\b/, 'Produce'],
  [/\bsweet potato/, 'Produce'],
  [/\b(broth|stock|bouillon)\b/, 'Pantry & spices'],
  [/\begg noodles?\b/, 'Grains, bread & pasta'],
  [/\b(black|cayenne|ground)\s+pepper\b/, 'Pantry & spices'],
  [/\bcanned\b.*\b(bean|chickpea|lentil)/, 'Beans, nuts & seeds'],
  [/\b(green|snap|snow)\s+peas?\b|\bgreen beans?\b/, 'Produce'],
]

export function grocerySection(name: string): GrocerySection {
  const n = name.toLowerCase()
  for (const [re, section] of SECTION_OVERRIDES) if (re.test(n)) return section
  for (const [section, words] of SECTION_KEYWORDS) {
    if (words.some((w) => new RegExp(`\\b${w}(?:s|es)?\\b`).test(n))) return section
  }
  return 'Other'
}

export interface ShoppingListItem {
  key: string
  /** Display name (first spelling seen) */
  name: string
  totalG: number
  meals: string[]
  days: string[]
}

export interface ShoppingListSection {
  section: GrocerySection
  items: ShoppingListItem[]
}

/** Combines the same ingredient across meals and days, grouped by store section. */
export function buildShoppingList(items: GroceryItem[]): ShoppingListSection[] {
  const byKey = new Map<string, ShoppingListItem>()
  for (const item of items) {
    const key = ingredientKey(item.name)
    const existing = byKey.get(key)
    if (!existing) {
      byKey.set(key, { key, name: item.name, totalG: item.servingG, meals: [item.mealName], days: [item.dayLabel] })
      continue
    }
    existing.totalG += item.servingG
    if (!existing.meals.includes(item.mealName)) existing.meals.push(item.mealName)
    if (!existing.days.includes(item.dayLabel)) existing.days.push(item.dayLabel)
  }

  const sections = new Map<GrocerySection, ShoppingListItem[]>()
  for (const item of Array.from(byKey.values())) {
    const s = grocerySection(item.name)
    sections.set(s, [...(sections.get(s) ?? []), item])
  }
  return GROCERY_SECTIONS.filter((s) => sections.has(s)).map((section) => ({
    section,
    items: sections.get(section)!.sort((a, b) => a.name.localeCompare(b.name)),
  }))
}

/** "450 g", "1.2 kg" */
export function formatAmount(grams: number): string {
  if (grams >= 1000) return `${Math.round(grams / 100) / 10} kg`
  return `${Math.round(grams)} g`
}

/** Plain-text list for copying into notes / messages. */
export function formatShoppingList(sections: ShoppingListSection[], checked: Set<string> = new Set()): string {
  const lines = ['Shopping list (NutriPath)', '']
  for (const { section, items } of sections) {
    const open = items.filter((i) => !checked.has(i.key))
    if (open.length === 0) continue
    lines.push(section.toUpperCase())
    for (const i of open) lines.push(`- ${i.name} — ${formatAmount(i.totalG)}`)
    lines.push('')
  }
  return lines.join('\n').trim()
}
