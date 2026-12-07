import { db, type CalTrackDB, type Entry, type MealIndex } from '../db'
import { logFood } from '../foods'
import { itemName, type ReviewItem } from './match'

/** Logs every reviewed item to a meal. Matched foods are saved to your foods so they match first next time. */
export async function logReviewItems(
  items: ReviewItem[],
  date: string,
  meal: MealIndex,
  database: CalTrackDB = db,
): Promise<number[]> {
  const ids: number[] = []
  for (const item of items) {
    if (item.amount <= 0) continue
    if (item.food) {
      ids.push(await logFood(item.food, item.amount, item.unit, date, meal, database))
      continue
    }
    const t = item.totals
    ids.push(
      await database.entries.add({
        date,
        meal,
        name: itemName(item),
        amount: item.amount,
        unit: item.unit,
        grams: t.grams,
        kcal: t.kcal,
        protein: t.protein,
        carbs: t.carbs,
        fat: t.fat,
        createdAt: Date.now(),
      } as Entry),
    )
  }
  return ids
}
