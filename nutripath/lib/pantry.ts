// lib/pantry.ts
// "Use what I have": ingredients the user already has at home. The meal plan
// is built around them, they're marked in the plan, and they're left off the
// grocery list. Pantry items still go through every safety and diet check.

import { ingredientKey } from '@/lib/ingredient-key'

export const MAX_PANTRY_ITEMS = 15
export const PANTRY_STORAGE_KEY = 'nutripath_pantry'

/** Cleans a list of pantry entries: lowercase, letters only, de-duplicated, capped. */
export function sanitizePantry(entries: string[]): string[] {
  const out: string[] = []
  for (const raw of entries) {
    const item = raw.toLowerCase().replace(/[^a-z\s'-]/g, ' ').replace(/\s+/g, ' ').trim()
    if (item.length < 2 || item.length > 40) continue
    if (out.some((o) => ingredientKey(o) === ingredientKey(item))) continue
    out.push(item)
    if (out.length >= MAX_PANTRY_ITEMS) break
  }
  return out
}

/** "rice, canned chickpeas\nspinach" → ['rice', 'canned chickpeas', 'spinach'] */
export function parsePantryInput(input: string): string[] {
  return sanitizePantry(input.split(/[,\n;]/))
}

/**
 * True when a plan ingredient is something the user said they have:
 * every word of the pantry item appears in the ingredient name
 * ("chickpeas" matches "canned chickpeas"; "rice" matches "brown rice").
 */
export function isPantryItem(ingredientName: string, pantry: string[]): boolean {
  if (pantry.length === 0) return false
  const words = new Set(singularWords(ingredientName))
  return pantry.some((p) => {
    const need = singularWords(p)
    return need.length > 0 && need.every((w) => words.has(w))
  })
}

/** Lowercase words with punctuation removed, each singularised ("Chickpeas," → "chickpea"). */
function singularWords(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z']+/)
    .filter(Boolean)
    .map((w) => ingredientKey(w))
}
