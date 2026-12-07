import type { Settings } from '../db'
import type { Totals } from '../entries'
import { useCountUp } from '../hooks/useCountUp'

const fmt = (n: number) => Math.round(n).toLocaleString()

const MACROS = [
  { key: 'protein', target: 'proteinTarget', label: 'Protein' },
  { key: 'carbs', target: 'carbsTarget', label: 'Carbs' },
  { key: 'fat', target: 'fatTarget', label: 'Fat' },
] as const

/**
 * The top of Today: calories eaten against the day's target, then a meter per macro.
 * Numbers count up and bars grow when you log, so you see what changed.
 */
export function DaySummary({ totals, settings }: { totals: Totals; settings: Settings }) {
  const target = settings.kcalTarget
  const eaten = useCountUp(totals.kcal)
  const left = target - eaten
  const over = left < 0

  return (
    <section className="card day-summary" aria-label="Today's totals">
      <div className="kcal-figure">
        <p className="kcal-eaten">
          <span className="kcal-eaten-number">{fmt(eaten)}</span>
          <span className="kcal-eaten-unit">kcal eaten</span>
        </p>
        <p className="kcal-target muted">of {fmt(target)}</p>
      </div>

      <Meter value={totals.kcal} target={target} label="Calories" thick />

      <p className={over ? 'kcal-left over' : 'kcal-left'}>
        {over ? `${fmt(-left)} kcal over your target` : `${fmt(left)} kcal left to eat`}
      </p>

      <div className="macro-list">
        {MACROS.map((m) => (
          <MacroRow key={m.key} label={m.label} value={totals[m.key]} target={settings[m.target]} />
        ))}
      </div>
    </section>
  )
}

function MacroRow({ label, value, target }: { label: string; value: number; target: number }) {
  const shown = useCountUp(value)
  const toGo = target - value
  return (
    <div className="macro-item">
      <span className="macro-name">{label}</span>
      <Meter value={value} target={target} label={label} />
      <span className="macro-figure">
        <strong>{fmt(shown)}</strong>
        <span className="muted"> / {fmt(target)} g</span>
      </span>
      <span className={toGo < 0 ? 'macro-left over' : 'macro-left muted'}>
        {toGo < 0 ? `${fmt(-toGo)} g over` : toGo < 0.5 ? 'Done' : `${fmt(toGo)} g to go`}
      </span>
    </div>
  )
}

/** A bar filling toward a target. Past the target, the extra shows in the warning colour. */
function Meter({ value, target, label, thick }: { value: number; target: number; label: string; thick?: boolean }) {
  const safeTarget = Math.max(target, 1)
  const over = value > safeTarget
  // When over, the whole bar is the total eaten and the target sits partway along it.
  const scale = over ? value : safeTarget
  const within = (Math.min(value, safeTarget) / scale) * 100
  const extra = over ? ((value - safeTarget) / scale) * 100 : 0
  return (
    <div
      className={thick ? 'meter thick' : 'meter'}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={Math.round(safeTarget)}
      aria-valuenow={Math.round(value)}
    >
      <div className="meter-fill" style={{ width: `${within}%` }} />
      {over && <div className="meter-over" style={{ width: `${extra}%` }} />}
    </div>
  )
}
