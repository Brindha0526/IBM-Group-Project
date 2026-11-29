'use client'

// app/(app)/grocery/page.tsx
// Shopping list built from meal-plan ingredients (stored in localStorage).
// "By aisle" combines the same ingredient across the week and groups it by
// store section; "By day" shows what each day's meals need.

import { useEffect, useMemo, useState } from 'react'
import {
  buildShoppingList,
  formatAmount,
  formatShoppingList,
  ingredientKey,
  loadCheckedKeys,
  loadGroceryItems,
  saveCheckedKeys,
  saveGroceryItems,
  type GroceryItem,
} from '@/lib/grocery'

type View = 'aisle' | 'day'

function GroceryListSection() {
  const [items, setItems] = useState<GroceryItem[]>([])
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [loaded, setLoaded] = useState(false)
  const [view, setView] = useState<View>('aisle')
  const [copied, setCopied] = useState<'copied' | 'failed' | null>(null)
  const [confirmClear, setConfirmClear] = useState(false)

  // localStorage is only available after mount
  useEffect(() => {
    setItems(loadGroceryItems())
    setChecked(loadCheckedKeys())
    setLoaded(true)
  }, [])

  const sections = useMemo(() => buildShoppingList(items), [items])
  const totalItems = sections.reduce((n, s) => n + s.items.length, 0)
  const checkedCount = sections.reduce((n, s) => n + s.items.filter((i) => checked.has(i.key)).length, 0)

  const byDay = useMemo(() => {
    const groups = new Map<string, GroceryItem[]>()
    for (const item of items) groups.set(item.dayLabel, [...(groups.get(item.dayLabel) ?? []), item])
    return Array.from(groups.entries())
  }, [items])

  function toggle(key: string) {
    setChecked((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      saveCheckedKeys(next)
      return next
    })
  }

  function removeIngredient(key: string) {
    const next = items.filter((i) => ingredientKey(i.name) !== key)
    setItems(next)
    saveGroceryItems(next)
  }

  function clearChecked() {
    const next = items.filter((i) => !checked.has(ingredientKey(i.name)))
    setItems(next)
    saveGroceryItems(next)
    const none = new Set<string>()
    setChecked(none)
    saveCheckedKeys(none)
  }

  function clearAll() {
    setItems([])
    saveGroceryItems([])
    const none = new Set<string>()
    setChecked(none)
    saveCheckedKeys(none)
    setConfirmClear(false)
  }

  async function copyList() {
    const text = formatShoppingList(sections, checked)
    try {
      // Phones get the share sheet (Messages, Notes…); desktops copy to clipboard
      if (typeof navigator.share === 'function' && window.matchMedia('(pointer: coarse)').matches) {
        await navigator.share({ title: 'Shopping list', text })
        return
      }
      await navigator.clipboard.writeText(text)
      setCopied('copied')
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return // share sheet dismissed
      setCopied('failed')
    }
    setTimeout(() => setCopied(null), 2500)
  }

  if (!loaded) return null

  if (items.length === 0) {
    return (
      <div className="bg-white border border-dashed border-gray-200 rounded-xl px-6 py-10 text-center space-y-2">
        <p className="text-gray-700 font-medium">Your grocery list is empty</p>
        <p className="text-sm text-gray-500">
          Go to{' '}
          <a href="/plan" className="text-blue-600 underline">Meal Plan</a>, generate a plan, then use{' '}
          <strong>Add plan to grocery list</strong> or <strong>Save to Grocery List</strong> on a meal.
        </p>
      </div>
    )
  }

  return (
    <section className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-md border border-gray-200 bg-white p-0.5 text-xs font-medium" role="tablist">
          {(['aisle', 'day'] as View[]).map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={`rounded px-3 py-1.5 ${view === v ? 'bg-green-600 text-white' : 'text-gray-600 hover:text-gray-900'}`}
            >
              {v === 'aisle' ? 'By aisle' : 'By day'}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={copyList}
            className="rounded border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:border-green-400"
          >
            {copied === 'copied' ? '✓ Copied' : copied === 'failed' ? 'Copy failed' : 'Copy / share list'}
          </button>
          {checkedCount > 0 && (
            <button
              type="button"
              onClick={clearChecked}
              className="rounded border border-gray-300 bg-white px-3 py-1.5 text-xs text-gray-600 hover:border-gray-400"
            >
              Remove checked ({checkedCount})
            </button>
          )}
          {confirmClear ? (
            <span className="flex items-center gap-1 text-xs">
              <span className="text-gray-600">Clear everything?</span>
              <button type="button" onClick={clearAll} className="rounded bg-red-600 px-2 py-1 font-medium text-white">Yes, clear</button>
              <button type="button" onClick={() => setConfirmClear(false)} className="rounded px-2 py-1 text-gray-600">Cancel</button>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="rounded border border-red-200 px-3 py-1.5 text-xs text-red-600 hover:text-red-700"
            >
              Clear list
            </button>
          )}
        </div>
      </div>

      {view === 'aisle' ? (
        <div className="space-y-4">
          {sections.map(({ section, items: sectionItems }) => (
            <div key={section} className="bg-white border border-gray-200 rounded-xl overflow-hidden">
              <div className="px-4 py-2.5 bg-gray-50 border-b border-gray-100">
                <h3 className="text-sm font-semibold text-gray-700">{section}</h3>
              </div>
              <ul className="divide-y divide-gray-100">
                {sectionItems.map((item) => {
                  const done = checked.has(item.key)
                  return (
                    <li key={item.key} className="flex items-center gap-3 px-4 py-2.5">
                      <input
                        type="checkbox"
                        checked={done}
                        onChange={() => toggle(item.key)}
                        aria-label={`Got ${item.name}`}
                        className="h-4 w-4 rounded border-gray-300 text-green-600"
                      />
                      <div className={`flex-1 min-w-0 ${done ? 'opacity-40 line-through' : ''}`}>
                        <p className="text-sm font-medium text-gray-900 capitalize">
                          {item.name} <span className="font-normal text-gray-500">— {formatAmount(item.totalG)}</span>
                        </p>
                        <p className="truncate text-xs text-gray-400">
                          {item.meals.length === 1 ? item.meals[0] : `${item.meals.length} meals`}
                          {item.days.length > 1 ? ` · ${item.days.length} days` : ` · ${item.days[0]}`}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeIngredient(item.key)}
                        aria-label={`Remove ${item.name}`}
                        title="Remove"
                        className="shrink-0 text-gray-300 hover:text-red-600"
                      >
                        ×
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          {byDay.map(([day, dayItems]) => (
            <div key={day} className="bg-white border border-gray-200 rounded-xl overflow-hidden">
              <div className="px-4 py-2.5 bg-gray-50 border-b border-gray-100">
                <h3 className="text-sm font-semibold text-gray-700">{day}</h3>
              </div>
              <ul className="divide-y divide-gray-100">
                {dayItems.map((item, idx) => {
                  const key = ingredientKey(item.name)
                  const done = checked.has(key)
                  return (
                    <li key={`${item.mealName}-${item.name}-${idx}`} className="flex items-center gap-3 px-4 py-2.5">
                      <input
                        type="checkbox"
                        checked={done}
                        onChange={() => toggle(key)}
                        aria-label={`Got ${item.name}`}
                        className="h-4 w-4 rounded border-gray-300 text-green-600"
                      />
                      <div className={`flex-1 min-w-0 ${done ? 'opacity-40 line-through' : ''}`}>
                        <p className="text-sm font-medium text-gray-900 capitalize">{item.name}</p>
                        <p className="text-xs text-gray-400">{formatAmount(item.servingG)} · {item.mealName}</p>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </div>
      )}

      <p className="text-xs text-gray-400">
        {checkedCount} of {totalItems} item{totalItems !== 1 ? 's' : ''} checked off. Amounts are combined across
        your saved meals.
      </p>
    </section>
  )
}

export default function GroceryPage() {
  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Grocery list</h1>
        <p className="mt-1 text-sm text-gray-500">
          Ingredients from your meal plan, combined and grouped by aisle. Tick items off as you shop.
        </p>
      </div>
      <GroceryListSection />
    </div>
  )
}
