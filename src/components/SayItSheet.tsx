import { useEffect, useRef, useState } from 'react'
import type { MealIndex } from '../db'
import { sumTotals } from '../entries'
import { loadUsdaFoods, myFoods } from '../foods'
import { logReviewItems } from '../ai/log'
import { itemName, matchOffline, matchOnline, withAmount, type MatchSource, type ReviewItem } from '../ai/match'
import { AiError, heardFoods, type HeardMeal } from '../ai/parse'
import { canRecord, chatConfig, useAiSettings } from '../ai/settings'
import { startRecording, transcribe, type Recording } from '../ai/voice'
import { Sheet } from './Sheet'

const fmt = (n: number) => Math.round(n).toLocaleString()

const MEAL_INDEX: Record<Exclude<HeardMeal, null>, MealIndex> = { breakfast: 0, lunch: 1, dinner: 2, snack: 3 }

const SOURCE_LABEL: Record<MatchSource, string> = {
  yours: 'Your food',
  uk: 'UK product',
  usda: 'Food database',
  estimate: 'AI estimate',
}

type Phase = 'idle' | 'recording' | 'listening' | 'thinking' | 'review'

interface Props {
  date: string
  meal: MealIndex
  mealNames: readonly string[]
  /** Start recording as soon as the sheet opens (when voice is set up). */
  autoRecord?: boolean
  onClose: () => void
  onLogged: (ids: number[], label: string) => void
  onOpenSettings: () => void
}

export function SayItSheet({ date, meal: initialMeal, mealNames, autoRecord, onClose, onLogged, onOpenSettings }: Props) {
  const ai = useAiSettings()
  const cfg = chatConfig(ai)
  const voice = canRecord(ai)
  const [phase, setPhase] = useState<Phase>('idle')
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [items, setItems] = useState<ReviewItem[]>([])
  const [meal, setMeal] = useState<MealIndex>(initialMeal)
  const [amounts, setAmounts] = useState<Record<string, string>>({})
  const recording = useRef<Recording | null>(null)
  const abort = useRef<AbortController | null>(null)
  const started = useRef(false)

  // Stop the mic and any request if the sheet closes mid-way.
  useEffect(
    () => () => {
      recording.current?.cancel()
      abort.current?.abort()
    },
    [],
  )

  useEffect(() => {
    if (autoRecord && voice && cfg && !started.current) {
      started.current = true
      record()
    }
    // Only on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const fail = (e: unknown) => {
    if ((e as Error).name === 'AbortError') return
    setError(e instanceof AiError ? e.message : 'Something went wrong. Try again.')
    setPhase('idle')
  }

  async function record() {
    setError(null)
    try {
      recording.current = await startRecording()
      setPhase('recording')
    } catch (e) {
      fail(e)
    }
  }

  async function stopRecording() {
    const rec = recording.current
    recording.current = null
    if (!rec) return
    setPhase('listening')
    try {
      const clip = await rec.stop()
      abort.current = new AbortController()
      const said = await transcribe(clip, ai.groqKey, abort.current.signal)
      if (!said) {
        setError("Didn't catch that. Try again, a bit closer to the mic.")
        setPhase('idle')
        return
      }
      setText((t) => (t.trim() ? `${t.trim()} ${said}` : said))
      await workOut(said)
    } catch (e) {
      fail(e)
    }
  }

  async function workOut(said = text) {
    if (!cfg || !said.trim()) return
    setError(null)
    setPhase('thinking')
    abort.current?.abort()
    const ctrl = new AbortController()
    abort.current = ctrl
    try {
      const [heard, mine, usda] = await Promise.all([
        heardFoods(said.trim(), cfg, ctrl.signal),
        myFoods(),
        loadUsdaFoods().catch(() => []),
      ])
      if (!heard.items.length) {
        setError("Didn't hear any food or drink in that. Try again.")
        setPhase('idle')
        return
      }
      const offline = heard.items.map((h) => matchOffline(h, mine, usda))
      const found = await Promise.all(offline.map((i) => matchOnline(i, ctrl.signal)))
      if (ctrl.signal.aborted) return
      setItems(found)
      setAmounts(Object.fromEntries(found.map((i) => [i.key, String(i.amount)])))
      if (heard.meal) setMeal(MEAL_INDEX[heard.meal])
      setPhase('review')
    } catch (e) {
      fail(e)
    }
  }

  const setAmount = (item: ReviewItem, value: string) => {
    setAmounts((a) => ({ ...a, [item.key]: value }))
    const n = Number(value.replace(',', '.'))
    if (Number.isFinite(n) && n > 0) setItems((list) => list.map((i) => (i.key === item.key ? withAmount(i, n) : i)))
  }

  const remove = (item: ReviewItem) => setItems((list) => list.filter((i) => i.key !== item.key))

  async function logAll() {
    const ids = await logReviewItems(items, date, meal)
    const label = items.length === 1 ? itemName(items[0]) : `${items.length} items to ${mealNames[meal]}`
    onLogged(ids, label)
    onClose()
  }

  if (!cfg) {
    return (
      <Sheet title="Say what you had" onClose={onClose}>
        <section className="card say-setup">
          <p>Voice logging needs a free Groq key. It takes about a minute:</p>
          <ol>
            <li>Sign up free at console.groq.com.</li>
            <li>Open API Keys and create a key.</li>
            <li>Paste it into Settings &gt; Voice logging.</li>
          </ol>
        </section>
        <button type="button" className="primary-button" onClick={onOpenSettings}>
          Open Settings
        </button>
      </Sheet>
    )
  }

  if (phase === 'review') {
    const total = sumTotals(items.map((i) => i.totals))
    return (
      <Sheet title="Check and log" onClose={onClose} onBack={() => setPhase('idle')}>
        <div className="meal-chips" role="radiogroup" aria-label="Meal">
          {mealNames.map((n, i) => (
            <button
              key={i}
              type="button"
              role="radio"
              aria-checked={meal === i}
              className={meal === i ? 'chip active' : 'chip'}
              onClick={() => setMeal(i as MealIndex)}
            >
              {n}
            </button>
          ))}
        </div>
        {items.length === 0 ? (
          <p className="hint">Nothing left to log. Go back to change what you said.</p>
        ) : (
          <section className="card list say-items">
            {items.map((item) => (
              <div key={item.key} className="say-item">
                <div className="say-item-main">
                  <span className="entry-name">{itemName(item)}</span>
                  <span className={item.source === 'estimate' ? 'say-source estimate' : 'say-source'}>
                    {SOURCE_LABEL[item.source]}
                  </span>
                  <span className="entry-macros muted">
                    P {fmt(item.totals.protein)} · C {fmt(item.totals.carbs)} · F {fmt(item.totals.fat)}
                  </span>
                </div>
                <div className="say-item-side">
                  <span className="entry-kcal">{fmt(item.totals.kcal)}</span>
                  <label className="say-amount">
                    <input
                      inputMode="decimal"
                      aria-label={`Amount of ${itemName(item)}`}
                      value={amounts[item.key] ?? String(item.amount)}
                      onChange={(e) => setAmount(item, e.target.value)}
                    />
                    <span className="muted small">{item.unit}</span>
                  </label>
                  <button type="button" className="text-button say-remove" aria-label={`Remove ${itemName(item)}`} onClick={() => remove(item)}>
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </section>
        )}
        {items.length > 0 && (
          <>
            <p className="hint">
              Total {fmt(total.kcal)} kcal · P {fmt(total.protein)} · C {fmt(total.carbs)} · F {fmt(total.fat)}
            </p>
            <button type="button" className="primary-button" onClick={logAll}>
              Log {items.length === 1 ? 'it' : `all ${items.length}`} to {mealNames[meal]}
            </button>
          </>
        )}
      </Sheet>
    )
  }

  const busy = phase === 'listening' || phase === 'thinking'

  return (
    <Sheet title="Say what you had" onClose={onClose}>
      {phase === 'recording' ? (
        <div className="say-recording">
          <button type="button" className="say-mic recording" aria-label="Stop and log" onClick={stopRecording}>
            <span className="say-stop" aria-hidden="true" />
          </button>
          <p className="hint center">Listening. Say everything you had, then tap to finish.</p>
        </div>
      ) : (
        <>
          <label className="visually-hidden" htmlFor="say-text">
            What did you have?
          </label>
          <textarea
            id="say-text"
            className="say-text"
            rows={3}
            placeholder="e.g. two slices of Warburtons toast with butter and a flat white"
            value={text}
            disabled={busy}
            onChange={(e) => setText(e.target.value)}
          />
          {busy && (
            <p className="hint center" role="status">
              {phase === 'listening' ? 'Writing down what you said…' : 'Working out the calories…'}
            </p>
          )}
          {error && (
            <p className="hint error" role="alert">
              {error}
            </p>
          )}
          {voice && (
            <button type="button" className="say-mic" aria-label="Record" disabled={busy} onClick={record}>
              <MicIcon />
            </button>
          )}
          <button type="button" className="primary-button" disabled={busy || !text.trim()} onClick={() => workOut()}>
            Work it out
          </button>
          {!voice && (
            <p className="hint center">Tip: use the mic on your keyboard, or add a free Groq key in Settings for one-tap voice.</p>
          )}
        </>
      )}
    </Sheet>
  )
}

export function MicIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
    </svg>
  )
}
