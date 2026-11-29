// lib/diet-rules.ts
// Deterministic enforcement of the dietary rules and food preferences a user
// gives during onboarding ("vegetarian", "halal", "no mushrooms"…).
//
// The AI is asked to follow them, but — like allergens — we never rely on the
// AI alone: every meal-plan ingredient is checked here and dropped if it
// conflicts. Recognised religious/ethical rules map to food groups; "no X" /
// "avoid X" style preferences become custom exclusions. Anything we don't
// recognise (e.g. "prefer spicy") is passed to the AI as a soft preference only.

import { matchAllergens } from '@/lib/safety'

/** Food groups that rules exclude. Matched by whole word (plurals allowed). */
const FOOD_GROUPS = {
  meat: [
    'meat', 'chicken', 'beef', 'pork', 'lamb', 'mutton', 'goat', 'veal', 'turkey', 'duck',
    'goose', 'venison', 'bison', 'rabbit', 'bacon', 'ham', 'sausage', 'salami', 'pepperoni',
    'prosciutto', 'pancetta', 'chorizo', 'steak', 'mince', 'hamburger', 'meatball',
    'hot dog', 'frankfurter', 'jerky', 'lard', 'gelatin', 'gelatine', 'broiler', 'drumstick',
    'brisket', 'poultry',
  ],
  // fish + shellfish (beyond crustaceans) for vegetarian / vegan / kosher
  seafood: [
    'squid', 'calamari', 'octopus', 'clam', 'mussel', 'oyster', 'scallop', 'seafood',
    'fish sauce', 'roe', 'caviar',
  ],
  pork: [
    'pork', 'bacon', 'ham', 'lard', 'prosciutto', 'pancetta', 'chorizo', 'salami', 'pepperoni',
    'gelatin', 'gelatine', 'pork rind', 'spare rib',
  ],
  beef: ['beef', 'veal', 'steak', 'brisket', 'hamburger', 'oxtail'],
  redMeat: ['beef', 'veal', 'steak', 'pork', 'lamb', 'mutton', 'goat', 'venison', 'bison', 'bacon', 'ham'],
  alcohol: [
    'wine', 'beer', 'ale', 'rum', 'vodka', 'whiskey', 'whisky', 'gin', 'brandy', 'sherry',
    'sake', 'mirin', 'liqueur', 'bourbon', 'tequila', 'alcohol',
  ],
  honey: ['honey'],
  gelatin: ['gelatin', 'gelatine'],
  // Jain diets avoid root vegetables
  rootVeg: [
    'onion', 'garlic', 'potato', 'carrot', 'beet', 'beetroot', 'radish', 'turnip', 'ginger',
    'leek', 'shallot', 'scallion', 'yam', 'sweet potato',
  ],
  glutenGrains: ['barley', 'rye', 'malt'],
} as const

type GroupKey = keyof typeof FOOD_GROUPS
/** FDA allergen keyword sets reused for groups they already cover well. */
type AllergenGroup = 'milk' | 'eggs' | 'fish' | 'crustacean shellfish' | 'wheat'

interface RuleDef {
  groups: GroupKey[]
  allergenGroups: AllergenGroup[]
}

/** Recognised rules, keyed by normalised phrase. */
const RULES: Record<string, RuleDef> = {
  vegan:        { groups: ['meat', 'seafood', 'honey', 'gelatin'], allergenGroups: ['milk', 'eggs', 'fish', 'crustacean shellfish'] },
  'plant based':{ groups: ['meat', 'seafood', 'honey', 'gelatin'], allergenGroups: ['milk', 'eggs', 'fish', 'crustacean shellfish'] },
  vegetarian:   { groups: ['meat', 'seafood', 'gelatin'], allergenGroups: ['fish', 'crustacean shellfish'] },
  pescatarian:  { groups: ['meat'], allergenGroups: [] },
  halal:        { groups: ['pork', 'alcohol'], allergenGroups: [] },
  kosher:       { groups: ['pork', 'seafood'], allergenGroups: ['crustacean shellfish'] },
  jain:         { groups: ['meat', 'seafood', 'rootVeg', 'gelatin'], allergenGroups: ['fish', 'crustacean shellfish', 'eggs'] },
  hindu:        { groups: ['beef'], allergenGroups: [] },
  'dairy free': { groups: [], allergenGroups: ['milk'] },
  'lactose free': { groups: [], allergenGroups: ['milk'] },
  'gluten free':{ groups: ['glutenGrains'], allergenGroups: ['wheat'] },
  'alcohol free': { groups: ['alcohol'], allergenGroups: [] },
  // "no X" forms of group names
  'no meat':    { groups: ['meat'], allergenGroups: [] },
  'no red meat':{ groups: ['redMeat'], allergenGroups: [] },
  'no pork':    { groups: ['pork'], allergenGroups: [] },
  'no beef':    { groups: ['beef'], allergenGroups: [] },
  'no alcohol': { groups: ['alcohol'], allergenGroups: [] },
  'no dairy':   { groups: [], allergenGroups: ['milk'] },
  'no eggs':    { groups: [], allergenGroups: ['eggs'] },
  'no egg':     { groups: [], allergenGroups: ['eggs'] },
  'no fish':    { groups: [], allergenGroups: ['fish'] },
  'no seafood': { groups: ['seafood'], allergenGroups: ['fish', 'crustacean shellfish'] },
  'no gluten':  { groups: ['glutenGrains'], allergenGroups: ['wheat'] },
}

const NEGATION = /^(?:no|avoid|avoids|avoiding|without|not|never|don'?t eat|do not eat|don'?t like|dislike|dislikes|hate|hates|can'?t eat|cannot eat)\s+(.+)$/

export interface DietRestriction {
  /** What the user wrote, for messages ("vegetarian", "no mushrooms") */
  label: string
  groups: GroupKey[]
  allergenGroups: AllergenGroup[]
  /** Custom words from "no X" preferences, matched as word prefixes */
  custom: string[]
}

function normalise(raw: string): string {
  return raw.trim().toLowerCase().replace(/[-_]/g, ' ').replace(/[^a-z' ]/g, '').replace(/\s+/g, ' ').trim()
}

function singularForms(word: string): string[] {
  const forms = [word]
  if (word.endsWith('ies') && word.length > 4) forms.push(word.slice(0, -3) + 'y')
  else if (word.endsWith('oes') && word.length > 4) forms.push(word.slice(0, -2))
  else if (word.endsWith('s') && !word.endsWith('ss') && word.length > 3) forms.push(word.slice(0, -1))
  return forms
}

/**
 * Turns the user's religious/ethical rules and free-text preferences into
 * enforceable restrictions. Unrecognised entries are ignored here (they still
 * reach the AI prompt as soft preferences).
 */
export function buildDietRestrictions(religiousRules: string[], preferences: string[]): DietRestriction[] {
  const out: DietRestriction[] = []
  for (const raw of [...religiousRules, ...preferences]) {
    const n = normalise(raw)
    if (!n) continue
    const rule = RULES[n] ?? RULES[n.replace(/^(?:strict|strictly|fully|mostly) /, '')]
    if (rule) {
      out.push({ label: raw.trim(), groups: rule.groups, allergenGroups: rule.allergenGroups, custom: [] })
      continue
    }
    const neg = n.match(NEGATION)
    if (neg) {
      const target = neg[1].trim()
      const asRule = RULES[`no ${target}`]
      if (asRule) {
        out.push({ label: raw.trim(), groups: asRule.groups, allergenGroups: asRule.allergenGroups, custom: [] })
      } else if (target.length >= 3) {
        out.push({ label: raw.trim(), groups: [], allergenGroups: [], custom: singularForms(target) })
      }
    }
  }
  return out
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function hasWord(text: string, keyword: string): boolean {
  return new RegExp(`\\b${escapeRegExp(keyword)}(?:s|es)?\\b`, 'i').test(text)
}

function hasWordPrefix(text: string, keyword: string): boolean {
  return new RegExp(`\\b${escapeRegExp(keyword)}`, 'i').test(text)
}

/** Labels of the restrictions that `text` (ingredient name / description) breaks. */
export function checkDietRestrictions(text: string, restrictions: DietRestriction[]): string[] {
  // USDA descriptions say e.g. "cooked, without salt" — a "without X" phrase
  // means the food does NOT contain X, so drop it before matching.
  const lower = text.toLowerCase().replace(/\bwithout\s+[a-z]+(?:\s+(?:or|and)\s+[a-z]+)?/g, ' ')
  const broken: string[] = []
  for (const r of restrictions) {
    const hit =
      r.groups.some((g) => FOOD_GROUPS[g].some((kw) => hasWord(lower, kw))) ||
      (r.allergenGroups.length > 0 && matchAllergens(lower, r.allergenGroups).length > 0) ||
      r.custom.some((kw) => hasWordPrefix(lower, kw))
    if (hit) broken.push(r.label)
  }
  return broken
}
