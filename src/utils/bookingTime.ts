// Dates and times for the booking page. The server speaks local (Seoul) date-times without a zone,
// so these helpers work on "YYYY-MM-DDTHH:mm" text and never convert zones.

const pad = (n: number) => String(n).padStart(2, '0')

export const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const slotKey = (d: Date) => `${dayKey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`

/** "2026-12-09T10:00" -> a local Date. */
export function parseSlot(key: string): Date {
  const [date, time = '00:00'] = key.split('T')
  const [y, m, d] = date.split('-').map(Number)
  const [h, mi] = time.split(':').map(Number)
  return new Date(y, m - 1, d, h, mi)
}

export function addMinutes(key: string, minutes: number): string {
  const d = parseSlot(key)
  d.setMinutes(d.getMinutes() + minutes)
  return slotKey(d)
}

/** The Monday of the week holding `d`. */
export function weekStart(d: Date): Date {
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7))
  return start
}

export const addDays = (d: Date, days: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days)

/** Half-hour starts from `first` to just before `last` (24-hour clock). */
export function halfHours(first: number, last: number): string[] {
  const out: string[] = []
  for (let h = first; h < last; h++) out.push(`${pad(h)}:00`, `${pad(h)}:30`)
  return out
}

/** The half hour that holds `now`, as a slot key. */
export function currentSlot(now: Date): string {
  const d = new Date(now)
  d.setMinutes(d.getMinutes() < 30 ? 0 : 30, 0, 0)
  return slotKey(d)
}

const DAYS = ['일', '월', '화', '수', '목', '금', '토']
export const dayLabel = (d: Date) => `${d.getMonth() + 1}/${d.getDate()} (${DAYS[d.getDay()]})`
export const timeOf = (key: string) => key.slice(11, 16)
