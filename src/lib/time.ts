// Times people read at a glance. The day shows only when it is not today.
export const clock = (v: string | number) => new Date(v).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
export const fullDate = (v: string | number) => new Date(v).toLocaleDateString("en-US", { month: "long", day: "2-digit", year: "numeric" })

export function dayWord(v: string | number, now = Date.now()): string {
  const start = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime() }
  const days = Math.round((start(new Date(v).getTime()) - start(now)) / 86400000)
  if (days === 0) return ""
  if (days === 1) return "Tomorrow"
  if (days === -1) return "Yesterday"
  if (days > 1 && days < 7) return new Date(v).toLocaleDateString("en-US", { weekday: "long" })
  return fullDate(v)
}

// 12:41 under an hour, 2h 14m under a day, 3d 4h beyond.
export function countdown(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  if (s < 3600) return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`
  const h = Math.floor(s / 3600)
  return h < 24 ? `${h}h ${Math.floor((s % 3600) / 60)}m` : `${Math.floor(h / 24)}d ${h % 24}h`
}

export function every(mins: number): string {
  if (mins % 10080 === 0) return mins === 10080 ? "week" : `${mins / 10080} weeks`
  if (mins % 1440 === 0) return mins === 1440 ? "day" : `${mins / 1440} days`
  if (mins % 60 === 0) return mins === 60 ? "hour" : `${mins / 60} hours`
  return `${mins} min`
}
