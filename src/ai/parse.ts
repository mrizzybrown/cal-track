import type { ChatConfig } from './settings'

/** One food or drink the AI heard, with its own estimate for the whole amount. */
export interface HeardFood {
  /** Short generic name to search food lists with, e.g. "egg boiled". */
  food: string
  brand: string | null
  amount: number
  /** As said: "slice", "pint", "g", "item"... */
  unit: string
  /** Estimated weight in grams (or ml for drinks) of the whole amount. */
  grams: number
  kcal: number
  protein: number
  carbs: number
  fat: number
}

export type HeardMeal = 'breakfast' | 'lunch' | 'dinner' | 'snack' | null

export interface HeardLog {
  meal: HeardMeal
  items: HeardFood[]
}

export const SYSTEM_PROMPT = `You turn what someone ate or drank into JSON for a UK calorie tracker.
Use British foods, brands and portion sizes (a pint is 568 ml, a mug of tea with milk is about 250 ml, a slice of bread about 40 g).
Reply with JSON only, in exactly this shape:
{"meal": "breakfast" | "lunch" | "dinner" | "snack" | null,
 "items": [{"food": string, "brand": string | null, "amount": number, "unit": string, "grams": number,
            "kcal": number, "protein": number, "carbs": number, "fat": number}]}
Rules:
- One item per food or drink. Ignore words that are not food or drink.
- "food": a short plain name to search a food database with, without the brand or amount, e.g. "bread wholemeal", "egg boiled", "flat white", "banana".
- "brand": the brand or shop if one was said (e.g. "Warburtons", "Tesco", "Greggs"), else null.
- "amount" and "unit": as said, e.g. 2 and "slice", 1 and "pint", 150 and "g". If no amount was said, use 1 typical portion with unit "portion".
- "grams": your estimate of the weight (or ml for drinks) of the whole amount.
- "kcal", "protein", "carbs", "fat": your best estimate for the whole amount, in kcal and grams.
- "meal": only if they said which meal (e.g. "for lunch"), else null.
- All numbers are plain numbers, not strings.`

const num = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null
}

const MEALS = ['breakfast', 'lunch', 'dinner', 'snack'] as const

/**
 * Reads the AI's reply. Tolerates code fences or text around the JSON, and drops items that make
 * no sense. Returns null when there is no usable JSON at all.
 */
export function readReply(text: string): HeardLog | null {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start === -1 || end <= start) return null
  let data: unknown
  try {
    data = JSON.parse(text.slice(start, end + 1))
  } catch {
    return null
  }
  if (!data || typeof data !== 'object') return null
  const d = data as { meal?: unknown; items?: unknown }
  const rawMeal = typeof d.meal === 'string' ? d.meal.toLowerCase().replace(/s$/, '') : null
  const meal = (MEALS as readonly string[]).includes(rawMeal ?? '') ? (rawMeal as HeardMeal) : null
  const items: HeardFood[] = []
  for (const raw of Array.isArray(d.items) ? d.items : []) {
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    const food = typeof r.food === 'string' ? r.food.trim() : ''
    const kcal = num(r.kcal)
    if (!food || kcal === null) continue
    const brand = typeof r.brand === 'string' && r.brand.trim() && r.brand.toLowerCase() !== 'null' ? r.brand.trim() : null
    items.push({
      food,
      brand,
      amount: num(r.amount) || 1,
      unit: typeof r.unit === 'string' && r.unit.trim() ? r.unit.trim() : 'portion',
      grams: num(r.grams) ?? 0,
      kcal: Math.round(kcal),
      protein: num(r.protein) ?? 0,
      carbs: num(r.carbs) ?? 0,
      fat: num(r.fat) ?? 0,
    })
  }
  return { meal, items }
}

export class AiError extends Error {}

/** A plain-English message for a failed request. */
export function errorMessage(status: number, provider: ChatConfig['provider'] | 'whisper'): string {
  const name = provider === 'openrouter' ? 'OpenRouter' : 'Groq'
  if (status === 401 || status === 403) return `${name} didn't accept your key. Check it in Settings.`
  if (status === 429) return `${name}'s free limit is used up for now. Try again in a minute, or type it in with +.`
  if (status === 402) return `${name} says this model isn't free. Pick a free model in Settings.`
  return `${name} had a problem (error ${status}). Try again.`
}

/** Asks the AI to turn what you said into foods. */
export async function heardFoods(said: string, cfg: ChatConfig, signal?: AbortSignal): Promise<HeardLog> {
  const body: Record<string, unknown> = {
    model: cfg.model,
    temperature: 0,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: said },
    ],
  }
  // Groq's gpt-oss models think first; a little is plenty here and keeps it fast.
  if (cfg.provider === 'groq' && cfg.model.includes('gpt-oss')) body.reasoning_effort = 'low'
  const headers: Record<string, string> = {
    Authorization: `Bearer ${cfg.key}`,
    'Content-Type': 'application/json',
  }
  if (cfg.provider === 'openrouter') {
    headers['HTTP-Referer'] = location.origin
    headers['X-Title'] = 'Cal Track'
  }
  let res: Response
  try {
    res = await fetch(cfg.url, { method: 'POST', headers, body: JSON.stringify(body), signal })
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    throw new AiError('No connection. Check your internet and try again.')
  }
  if (!res.ok) throw new AiError(errorMessage(res.status, cfg.provider))
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] }
  const reply = readReply(data.choices?.[0]?.message?.content ?? '')
  if (!reply) throw new AiError("Couldn't make sense of the reply. Try again.")
  return reply
}
