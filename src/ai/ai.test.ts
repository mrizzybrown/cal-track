import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { CalTrackDB } from '../db'
import { entriesForDate } from '../entries'
import { usdaToCandidate, type FoodCandidate } from '../foods'
import { logReviewItems } from './log'
import { estimateItem, itemName, matchOffline, plausible, portionFor, withAmount } from './match'
import { readReply, type HeardFood } from './parse'
import { chatConfig, DEFAULT_AI } from './settings'

const heard = (over: Partial<HeardFood>): HeardFood => ({
  food: 'banana',
  brand: null,
  amount: 1,
  unit: 'item',
  grams: 120,
  kcal: 105,
  protein: 1.3,
  carbs: 27,
  fat: 0.4,
  ...over,
})

// A few real rows from the bundled USDA list.
const usda = (
  [
    ['Bananas, dehydrated, or banana powder', 346, 3.9, 88.3, 1.8],
    ['Bananas, raw', 89, 1.1, 22.8, 0.3],
    ['Chicken breast tenders, breaded, cooked, microwaved', 252, 16.4, 17.6, 12.9],
    ['Curry powder', 325, 14.3, 55.8, 14],
  ] as Parameters<typeof usdaToCandidate>[0][]
).map(usdaToCandidate)

const toast: FoodCandidate = {
  key: 'food:1',
  id: 1,
  name: 'Toastie loaf',
  brand: 'Warburtons',
  source: 'off',
  sourceId: '123',
  kcal: 240,
  protein: 9,
  carbs: 45,
  fat: 2,
  servings: [{ label: 'slice', grams: 50 }],
}

describe('reading the AI reply', () => {
  it('reads items and the meal, even inside a code fence', () => {
    const r = readReply(
      '```json\n{"meal":"Lunch","items":[{"food":"flat white","brand":null,"amount":1,"unit":"cup","grams":"240","kcal":120,"protein":7,"carbs":10,"fat":6}]}\n```',
    )
    expect(r?.meal).toBe('lunch')
    expect(r?.items).toEqual([
      { food: 'flat white', brand: null, amount: 1, unit: 'cup', grams: 240, kcal: 120, protein: 7, carbs: 10, fat: 6 },
    ])
  })

  it('maps "snacks" to snack and drops items with no food or calories', () => {
    const r = readReply('{"meal":"snacks","items":[{"food":"","kcal":10},{"food":"crisps","kcal":"abc"},{"food":"apple","kcal":52}]}')
    expect(r?.meal).toBe('snack')
    expect(r?.items.map((i) => i.food)).toEqual(['apple'])
    expect(r?.items[0].unit).toBe('portion')
    expect(r?.items[0].amount).toBe(1)
  })

  it('returns null for text with no JSON', () => {
    expect(readReply('Sorry, I cannot help')).toBeNull()
    expect(readReply('{broken')).toBeNull()
  })
})

describe('matching heard foods', () => {
  it('uses a serving that matches what was said', () => {
    expect(portionFor(toast, heard({ unit: 'slices', amount: 2 }))).toEqual({ amount: 2, unit: 'slice' })
  })

  it('falls back to the estimated grams', () => {
    expect(portionFor(toast, heard({ unit: 'piece', grams: 80 }))).toEqual({ amount: 80, unit: 'g' })
  })

  it('only trusts matches near the AI estimate', () => {
    expect(plausible(240, 210, 2.5)).toBe(true)
    expect(plausible(900, 210, 2.5)).toBe(false)
    expect(plausible(30, 5, 2.5)).toBe(true)
  })

  it('prefers your own foods', () => {
    const item = matchOffline(heard({ food: 'toastie', brand: 'Warburtons', unit: 'slice', amount: 2, grams: 100, kcal: 230 }), [toast], usda)
    expect(item.source).toBe('yours')
    expect(item.totals.kcal).toBe(240)
    expect(itemName(item)).toBe('Toastie loaf (Warburtons)')
  })

  it('finds plain foods in the USDA list', () => {
    const item = matchOffline(heard({}), [], usda)
    expect(item.source).toBe('usda')
    expect(item.food?.name).toBe('Bananas, raw')
    expect(item.unit).toBe('g')
    expect(item.totals.kcal).toBe(107)
  })

  it("uses the AI estimate when nothing sensible matches", () => {
    const item = matchOffline(heard({ food: 'chicken katsu curry', kcal: 750, grams: 450 }), [], usda)
    expect(item.source).toBe('estimate')
    expect(item.totals.kcal).toBe(750)
  })

  it('rescales an item when you change the amount', () => {
    const est = estimateItem(heard({ food: 'flat white', amount: 1, unit: 'cup', kcal: 120, protein: 7, grams: 240 }))
    const two = withAmount(est, 2)
    expect(two.totals.kcal).toBe(240)
    expect(two.totals.protein).toBe(14)
    const matched = matchOffline(heard({ food: 'toastie', unit: 'slice', amount: 1, kcal: 120 }), [toast], [])
    expect(withAmount(matched, 3).totals.kcal).toBe(360)
  })
})

describe('logging reviewed items', () => {
  it('logs matched foods and estimates to the chosen meal', async () => {
    const db = new CalTrackDB('ai-log')
    const banana = matchOffline(heard({}), [], usda)
    const coffee = estimateItem(heard({ food: 'flat white', unit: 'cup', kcal: 120, protein: 7, carbs: 10, fat: 6, grams: 240 }))
    const ids = await logReviewItems([banana, coffee], '2026-12-07', 0, db)
    expect(ids).toHaveLength(2)
    const logged = await entriesForDate('2026-12-07', db)
    expect(logged.map((e) => [e.name, e.kcal, e.meal])).toEqual([
      ['Bananas, raw', 107, 0],
      ['Flat white', 120, 0],
    ])
    // The matched food is saved, so it comes up as one of yours next time.
    expect(await db.foods.count()).toBe(1)
  })
})

describe('AI settings', () => {
  it('needs a key', () => {
    expect(chatConfig(DEFAULT_AI)).toBeNull()
  })

  it('uses the chosen service, or the other one when only it has a key', () => {
    expect(chatConfig({ ...DEFAULT_AI, groqKey: 'g' })?.provider).toBe('groq')
    expect(chatConfig({ ...DEFAULT_AI, provider: 'openrouter', groqKey: 'g' })?.provider).toBe('groq')
    const or = chatConfig({ ...DEFAULT_AI, provider: 'openrouter', groqKey: 'g', openrouterKey: ' o ' })
    expect(or).toMatchObject({ provider: 'openrouter', key: 'o', model: 'openrouter/free' })
  })
})
