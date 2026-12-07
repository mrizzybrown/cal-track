import { useCallback, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getSettings, type Entry, type MealIndex } from '../db'
import { dateLabel, entriesForDate, mealForTime, shiftDateKey, sumTotals } from '../entries'
import { copyMealFromDay } from '../savedMeals'
import { localDateKey } from '../units'
import { AddFoodSheet } from '../components/AddFoodSheet'
import { SaveMealSheet } from '../components/SaveMealSheet'
import { MicIcon, SayItSheet } from '../components/SayItSheet'
import { Toast, type ToastState } from '../components/Toast'
import { DaySummary } from '../components/DaySummary'

type SheetState = { meal: MealIndex; entry?: Entry } | null

const fmt = (n: number) => Math.round(n).toLocaleString()

const previousHas = (entries: Entry[], meal: MealIndex) => entries.some((e) => e.meal === meal)

export function TodayScreen({ onOpenSettings }: { onOpenSettings: () => void }) {
  const today = localDateKey()
  const [date, setDate] = useState(today)
  const [sheet, setSheet] = useState<SheetState>(null)
  const [saveSheet, setSaveSheet] = useState<{ entries: Entry[]; name: string } | null>(null)
  const [toast, setToast] = useState<ToastState | null>(null)
  const [sayIt, setSayIt] = useState(false)
  const clearToast = useCallback(() => setToast(null), [])

  const settings = useLiveQuery(() => getSettings(), [])
  const entries = useLiveQuery(() => entriesForDate(date), [date])
  const previousDay = shiftDateKey(date, -1)
  const previous = useLiveQuery(() => entriesForDate(previousDay), [previousDay])
  if (!settings || !entries || !previous) return null

  const onLogged = (ids: number[], label: string) =>
    setToast({ message: `Logged ${label}`, undo: () => db.entries.bulkDelete(ids) })

  const copyPrevious = async (meal: MealIndex, name: string) => {
    const ids = await copyMealFromDay(previousDay, date, meal)
    if (!ids.length) return
    setToast({
      message: `Copied ${name} from ${dateLabel(previousDay, today).toLowerCase()}`,
      undo: () => db.entries.bulkDelete(ids),
    })
  }

  const totals = sumTotals(entries)

  return (
    <>
      <header className="screen-header day-header">
        <button type="button" className="icon-button" aria-label="Previous day" onClick={() => setDate(shiftDateKey(date, -1))}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" />
          </svg>
        </button>
        <button type="button" className="day-title" onClick={() => setDate(today)} aria-label="Go to today">
          <h1>{dateLabel(date, today)}</h1>
        </button>
        <button type="button" className="icon-button" aria-label="Next day" onClick={() => setDate(shiftDateKey(date, 1))}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M9 5l7 7-7 7" />
          </svg>
        </button>
      </header>

      <DaySummary totals={totals} settings={settings} />

      {settings.mealNames.map((name, i) => {
        const meal = i as MealIndex
        const items = entries.filter((e) => e.meal === meal)
        const mealKcal = sumTotals(items).kcal
        return (
          <section key={i} className="card meal">
            <div className="meal-head">
              <h2>{name}</h2>
              <span className="muted">{fmt(mealKcal)} kcal</span>
              <button type="button" className="add-button" aria-label={`Add to ${name}`} onClick={() => setSheet({ meal })}>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 5v14M5 12h14" />
                </svg>
              </button>
            </div>
            {items.map((e) => (
              <button key={e.id} type="button" className="entry-row" onClick={() => setSheet({ meal, entry: e })}>
                <span className="entry-name">{e.name}</span>
                <span className="entry-macros muted">
                  P {fmt(e.protein)} · C {fmt(e.carbs)} · F {fmt(e.fat)}
                </span>
                <span className="entry-kcal">{fmt(e.kcal)}</span>
              </button>
            ))}
            {items.length > 0 ? (
              <div className="meal-actions">
                <button type="button" className="link-button" onClick={() => setSaveSheet({ entries: items, name })}>
                  Save {name.toLowerCase()} to My Meals
                </button>
              </div>
            ) : (
              previousHas(previous, meal) && (
                <div className="meal-actions">
                  <button type="button" className="link-button" onClick={() => copyPrevious(meal, name)}>
                    Copy {dateLabel(previousDay, today).toLowerCase()}'s {name.toLowerCase()} (
                    {fmt(sumTotals(previous.filter((p) => p.meal === meal)).kcal)} kcal)
                  </button>
                </div>
              )
            )}
          </section>
        )
      })}

      <button type="button" className="fab fab-voice" aria-label="Say what you had" onClick={() => setSayIt(true)}>
        <MicIcon />
      </button>
      <button
        type="button"
        className="fab fab-add"
        aria-label="Add food"
        onClick={() => setSheet({ meal: date === today ? mealForTime() : 3 })}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 5v14M5 12h14" />
        </svg>
      </button>

      {sheet && (
        <AddFoodSheet
          date={date}
          meal={sheet.meal}
          entry={sheet.entry}
          mealNames={settings.mealNames}
          onClose={() => setSheet(null)}
          onLogged={onLogged}
        />
      )}

      {sayIt && (
        <SayItSheet
          date={date}
          meal={date === today ? mealForTime() : 3}
          mealNames={settings.mealNames}
          autoRecord
          onClose={() => setSayIt(false)}
          onLogged={onLogged}
          onOpenSettings={() => {
            setSayIt(false)
            onOpenSettings()
          }}
        />
      )}

      {saveSheet && (
        <SaveMealSheet
          entries={saveSheet.entries}
          defaultName={saveSheet.name}
          onClose={() => setSaveSheet(null)}
          onSaved={(n) => setToast({ message: `Saved ${n} to My Meals` })}
        />
      )}

      {toast && <Toast toast={toast} onDone={clearToast} />}
    </>
  )
}
