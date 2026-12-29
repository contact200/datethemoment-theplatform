import type { ReactNode } from "react"
import "./stats.css"

export type Stat = { label: string; value: ReactNode; note?: ReactNode; strong?: boolean }

// One way to show numbers on every tab: small label, big value, quiet note.
export default function Stats({ items, compact = false }: { items: Stat[]; compact?: boolean }) {
  return (
    <dl className={compact ? "dtm-stats is-compact" : "dtm-stats"}>
      {items.map((s) => (
        <div key={s.label} className={s.strong ? "dtm-stat is-strong" : "dtm-stat"}>
          <dt>{s.label}</dt>
          <dd>{s.value}</dd>
          {s.note ? <p>{s.note}</p> : null}
        </div>
      ))}
    </dl>
  )
}
