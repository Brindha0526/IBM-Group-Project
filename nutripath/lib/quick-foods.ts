// lib/quick-foods.ts
// "Quick add" on the food log: foods the user logs often or logged recently,
// derived from their own log history (no extra storage). Pure, so it's tested.

export interface QuickFoodSource {
  fdcId: string
  foodName: string
  servingG: number
  loggedAt: string
}

export interface QuickFood {
  fdcId: string
  foodName: string
  /** Serving size used most recently — what one tap logs */
  servingG: number
  count: number
  lastLoggedAt: string
}

export interface QuickFoods {
  /** Logged at least twice, most often first */
  frequent: QuickFood[]
  /** Most recent first, excluding anything already in `frequent` */
  recent: QuickFood[]
}

export function buildQuickFoods(logs: QuickFoodSource[], limit = 6): QuickFoods {
  const byFood = new Map<string, QuickFood>()
  for (const log of logs) {
    const existing = byFood.get(log.fdcId)
    if (!existing) {
      byFood.set(log.fdcId, {
        fdcId: log.fdcId,
        foodName: log.foodName,
        servingG: log.servingG,
        count: 1,
        lastLoggedAt: log.loggedAt,
      })
      continue
    }
    existing.count++
    if (log.loggedAt > existing.lastLoggedAt) {
      existing.lastLoggedAt = log.loggedAt
      existing.servingG = log.servingG
      existing.foodName = log.foodName
    }
  }

  const all = Array.from(byFood.values())
  const frequent = all
    .filter((f) => f.count >= 2)
    .sort((a, b) => b.count - a.count || b.lastLoggedAt.localeCompare(a.lastLoggedAt))
    .slice(0, limit)
  const inFrequent = new Set(frequent.map((f) => f.fdcId))
  const recent = all
    .filter((f) => !inFrequent.has(f.fdcId))
    .sort((a, b) => b.lastLoggedAt.localeCompare(a.lastLoggedAt))
    .slice(0, limit)
  return { frequent, recent }
}

/** Short chip label: "Chickpeas, mature seeds, canned…" → "Chickpeas, mature seeds" */
export function shortFoodName(name: string, max = 32): string {
  const parts = name.split(',').map((p) => p.trim()).filter(Boolean)
  let label = parts[0] ?? name
  for (const p of parts.slice(1)) {
    if ((label + ', ' + p).length > max) break
    label += ', ' + p
  }
  return label.length > max ? label.slice(0, max - 1) + '…' : label
}
