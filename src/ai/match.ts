import type { Totals } from '../entries'
import { nutritionFor, searchFoods, searchOpenFoodFacts, type FoodCandidate } from '../foods'
import type { HeardFood } from './parse'

/** Where an item's calories come from, best first. */
export type MatchSource = 'yours' | 'uk' | 'usda' | 'estimate'

export interface ReviewItem {
  key: string
  heard: HeardFood
  source: MatchSource
  /** The food it matched. None for AI estimates. */
  food?: FoodCandidate
  amount: number
  unit: string
  totals: Totals & { grams?: number }
}

const singular = (s: string) =>
  s
    .toLowerCase()
    .trim()
    .replace(/(ch|sh|ss|x)es$/, '$1')
    .replace(/([^s])s$/, '$1')

/** The amount and unit to log a matched food in, from what was said. Null if it can't be worked out. */
export function portionFor(food: FoodCandidate, heard: HeardFood): { amount: number; unit: string } | null {
  const said = singular(heard.unit)
  const serving = food.servings.find((s) => singular(s.label) === said || singular(s.label).split(/\s+/).includes(said))
  if (serving) return { amount: heard.amount, unit: serving.label }
  if (food.servingOnly) return food.servings.length ? { amount: heard.amount, unit: food.servings[0].label } : null
  if (said === 'g' || said === 'ml' || said === 'gram' || said === 'millilitre') return { amount: heard.amount, unit: 'g' }
  if (heard.grams > 0) return { amount: Math.round(heard.grams), unit: 'g' }
  return null
}

/**
 * A match is only trusted when its calories are in the same ballpark as the AI's own estimate.
 * That catches a search landing on the wrong food ("toast" matching a toasted snack bar).
 */
export function plausible(kcal: number, estimate: number, factor: number): boolean {
  if (estimate < 40 && kcal < 80) return true
  return kcal <= estimate * factor && kcal >= estimate / factor
}

let counter = 0
const nextKey = () => `heard-${++counter}`

export function estimateItem(heard: HeardFood): ReviewItem {
  return {
    key: nextKey(),
    heard,
    source: 'estimate',
    amount: heard.amount,
    unit: heard.unit,
    totals: { kcal: heard.kcal, protein: heard.protein, carbs: heard.carbs, fat: heard.fat, grams: heard.grams || undefined },
  }
}

function tryFood(food: FoodCandidate, heard: HeardFood, source: MatchSource, factor: number): ReviewItem | null {
  const portion = portionFor(food, heard)
  if (!portion) return null
  const totals = nutritionFor(food, portion.amount, portion.unit)
  if (!plausible(totals.kcal, heard.kcal, factor)) return null
  return { key: nextKey(), heard, source, food, ...portion, totals }
}

/** Matches a heard food against your foods, then the bundled USDA list. Falls back to the AI's estimate. */
export function matchOffline(heard: HeardFood, mine: FoodCandidate[], usda: FoodCandidate[]): ReviewItem {
  const queries = heard.brand ? [`${heard.food} ${heard.brand}`, heard.food] : [heard.food]
  for (const q of queries) {
    for (const food of searchFoods(q, mine, [], 3)) {
      const hit = tryFood(food, heard, 'yours', 3)
      if (hit) return hit
    }
  }
  // Generic foods only: a brand said out loud means a product, which USDA doesn't have.
  if (!heard.brand) {
    for (const food of searchFoods(heard.food, [], usda, 3)) {
      const hit = tryFood(food, heard, 'usda', 2.5)
      if (hit) return hit
    }
  }
  return estimateItem(heard)
}

/** For branded items not in your foods, looks for the product on Open Food Facts (UK). */
export async function matchOnline(item: ReviewItem, signal?: AbortSignal): Promise<ReviewItem> {
  const { heard } = item
  if (!heard.brand || item.source === 'yours') return item
  try {
    const found = await searchOpenFoodFacts(`${heard.brand} ${heard.food}`, signal)
    for (const food of found.slice(0, 5)) {
      const hit = tryFood(food, heard, 'uk', 2.5)
      if (hit) return { ...hit, key: item.key }
    }
  } catch {
    // Offline or rate limited: keep what we have.
  }
  return item
}

/** Changes how much of an item you had, rescaling its nutrition. */
export function withAmount(item: ReviewItem, amount: number): ReviewItem {
  if (item.food) return { ...item, amount, totals: nutritionFor(item.food, amount, item.unit) }
  const k = item.amount > 0 ? amount / item.amount : 1
  const h = item.heard
  const r1 = (n: number) => Math.round(n * 10) / 10
  return {
    ...item,
    amount,
    totals: {
      kcal: Math.round(h.kcal * (amount / h.amount)),
      protein: r1(h.protein * (amount / h.amount)),
      carbs: r1(h.carbs * (amount / h.amount)),
      fat: r1(h.fat * (amount / h.amount)),
      grams: item.totals.grams ? Math.round(item.totals.grams * k) : undefined,
    },
  }
}

/** The name an item is shown and logged with. */
export function itemName(item: ReviewItem): string {
  if (item.food) return item.food.brand ? `${item.food.name} (${item.food.brand})` : item.food.name
  const h = item.heard
  const name = h.food.charAt(0).toUpperCase() + h.food.slice(1)
  return h.brand ? `${name} (${h.brand})` : name
}
