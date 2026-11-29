// lib/usda.ts
// Wraps USDA FoodData Central REST API (server-side only).
// USDA_API_KEY must never be prefixed with NEXT_PUBLIC_.

import type { USDAFoodSummary, USDAFoodDetail, USDANutrient } from '@/types/usda'

const BASE = 'https://api.nal.usda.gov/fdc/v1'

function apiKey(): string {
  // An empty USDA_API_KEY= line (e.g. in .env.local, which wins over .env)
  // must not send an empty key — fall back to the rate-limited DEMO_KEY.
  const key = process.env.USDA_API_KEY?.trim()
  if (!key) {
    if (!warnedNoKey) {
      console.warn('USDA_API_KEY is not set — using DEMO_KEY (30 requests/hour). Lookups will fail quickly.')
      warnedNoKey = true
    }
    return 'DEMO_KEY'
  }
  return key
}
let warnedNoKey = false

// ---------------------------------------------------------------------------
// Request helper: limits concurrency, retries rate limits / server errors,
// and caches responses. A 7-day meal plan looks up ~100 ingredients at once;
// firing them all in parallel trips USDA's rate limiting, and the same
// ingredients (rice, olive oil…) repeat across days.
// ---------------------------------------------------------------------------

const MAX_CONCURRENT = 6
const MAX_ATTEMPTS = 3
const CACHE_TTL_MS = 6 * 60 * 60 * 1000
const CACHE_MAX = 2000

let active = 0
const waiting: Array<() => void> = []

async function withSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= MAX_CONCURRENT) await new Promise<void>((resolve) => waiting.push(resolve))
  active++
  try {
    return await fn()
  } finally {
    active--
    waiting.shift()?.()
  }
}

const cache = new Map<string, { at: number; value: unknown }>()

function cacheGet<T>(key: string): T | undefined {
  const hit = cache.get(key)
  if (!hit) return undefined
  if (Date.now() - hit.at > CACHE_TTL_MS) {
    cache.delete(key)
    return undefined
  }
  return hit.value as T
}

function cacheSet(key: string, value: unknown) {
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string)
  cache.set(key, { at: Date.now(), value })
}

/** GET a USDA endpoint as JSON; null on a definitive failure (logged). */
async function usdaGet<T>(pathAndQuery: string): Promise<T | null> {
  const url = `${BASE}${pathAndQuery}${pathAndQuery.includes('?') ? '&' : '?'}api_key=${apiKey()}`
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const res = await withSlot(() =>
        fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(15000) })
      )
      if (res.ok) return (await res.json()) as T
      const retryable = res.status === 429 || res.status >= 500
      if (!retryable || attempt === MAX_ATTEMPTS) {
        console.error(`USDA ${res.status} for ${pathAndQuery.split('?')[0]}${res.status === 403 ? ' (check USDA_API_KEY)' : ''}`)
        return null
      }
    } catch (err) {
      if (attempt === MAX_ATTEMPTS) {
        console.error(`USDA request failed for ${pathAndQuery.split('?')[0]}:`, err)
        return null
      }
    }
    await new Promise((r) => setTimeout(r, 400 * 2 ** (attempt - 1)))
  }
  return null
}

// ---------------------------------------------------------------------------
// Ingredient-name fallback: AI ingredient names often carry preparation words
// ("fresh chopped cilantro", "boneless skinless chicken thighs") that make a
// USDA search come back empty. Strip them for a second try.
// ---------------------------------------------------------------------------

const DESCRIPTOR_WORDS = new Set([
  'fresh', 'freshly', 'chopped', 'diced', 'minced', 'sliced', 'shredded', 'grated', 'crushed',
  'ground', 'cooked', 'uncooked', 'steamed', 'roasted', 'grilled', 'baked', 'toasted', 'sauteed',
  'organic', 'large', 'medium', 'small', 'baby', 'boneless', 'skinless', 'lean', 'extra',
  'virgin', 'low-fat', 'lowfat', 'nonfat', 'fat-free', 'reduced-fat', 'plain', 'unsweetened',
  'dried', 'frozen', 'canned', 'whole', 'halved', 'cubed', 'peeled', 'ripe', 'mixed', 'light',
])

/** "Fresh chopped cilantro leaves" → "cilantro leaves"; null if nothing changes. */
export function simplifyIngredientName(name: string): string | null {
  const words = name
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/[^a-z\s-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
  const kept = words.filter((w) => !DESCRIPTOR_WORDS.has(w))
  const simplified = kept.join(' ').trim()
  if (!simplified || simplified === name.toLowerCase().trim()) return null
  return simplified
}

// ---------------------------------------------------------------------------
// searchFoods — queries Foundation and SR Legacy (most reliable), plus
// Survey (FNDDS), which covers mixed dishes like curries and casseroles
// ---------------------------------------------------------------------------

export async function searchFoods(query: string): Promise<USDAFoodSummary[]> {
  const results = await searchOnce(query)
  if (results.length > 0) return results
  const simpler = simplifyIngredientName(query)
  return simpler ? searchOnce(simpler) : results
}

async function searchOnce(query: string): Promise<USDAFoodSummary[]> {
  const cacheKey = `search:${query.toLowerCase().trim()}`
  const cached = cacheGet<USDAFoodSummary[]>(cacheKey)
  if (cached) return cached

  const data = await usdaGet<{
    foods?: Array<{ fdcId: number; description: string; brandOwner?: string; dataType: string }>
  }>(
    `/foods/search?query=${encodeURIComponent(query)}` +
      `&dataType=Foundation,SR%20Legacy,Survey%20(FNDDS)&pageSize=20`
  )
  if (!data) return [] // failure: don't cache, so the next request retries

  const results = (data.foods ?? []).map((f) => ({
    fdcId: String(f.fdcId),
    description: f.description,
    brandOwner: f.brandOwner,
    dataType: f.dataType,
  }))
  cacheSet(cacheKey, results)
  return results
}

// ---------------------------------------------------------------------------
// getFoodDetail — fetches full nutrient profile for a single food
// ---------------------------------------------------------------------------

export async function getFoodDetail(fdcId: string): Promise<USDAFoodDetail | null> {
  const cacheKey = `food:${fdcId}`
  const cached = cacheGet<USDAFoodDetail>(cacheKey)
  if (cached) return cached

  const data = await usdaGet<{
    fdcId: number
    description: string
    dataType: string
    foodNutrients?: Array<{
      nutrient: { id: number; name: string; unitName: string }
      amount?: number
    }>
    ingredients?: string
  }>(`/food/${encodeURIComponent(fdcId)}`)
  if (!data) return null

  const nutrients: USDANutrient[] = (data.foodNutrients ?? [])
    .filter((n) => n.amount !== undefined && n.amount !== null)
    .map((n) => ({
      nutrientId: n.nutrient.id,
      nutrientName: n.nutrient.name,
      value: n.amount!,
      unitName: n.nutrient.unitName,
    }))

  const detail: USDAFoodDetail = {
    fdcId: String(data.fdcId),
    description: data.description,
    dataType: data.dataType,
    nutrients,
    ingredients: data.ingredients,
  }
  cacheSet(cacheKey, detail)
  return detail
}
