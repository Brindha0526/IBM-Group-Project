// lib/ingredient-key.ts
// Shared by the grocery list and pantry matching.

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
