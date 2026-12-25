import { seoulDateStamp } from './seoulDate.ts'

// Dates and times for the booking page. The club runs on Seoul time, and the server speaks Seoul
// date-times without a zone. Everything here works on "YYYY-MM-DD" and "YYYY-MM-DDTHH:mm" text and
// does its arithmetic in UTC, so the browser's own zone and daylight-saving changes never matter.

// The room's rules, shared by the timetable, the booking form and the block form (the server holds the same numbers).
export const OPEN_HOUR = 9
export const CLOSE_HOUR = 22
export const STEP_MINUTES = 30
export const MAX_MINUTES = 180
export const MAX_DAYS_AHEAD = 14
/** Members may look this many days back; officers further. */
export const VIEW_BACK_DAYS = 7
export const VIEW_AHEAD_DAYS = 60

const pad = (n: number) => String(n).padStart(2, '0')
const seoulClock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

/** Today in Seoul, "YYYY-MM-DD". */
export const seoulToday = (now = new Date()) => seoulDateStamp(now)
/** The minute in Seoul, "YYYY-MM-DDTHH:mm". */
export const seoulMinute = (now = new Date()) => `${seoulDateStamp(now)}T${seoulClock.format(now)}`

const utcOf = (key: string) => {
  const [date, time = '00:00'] = key.split('T')
  const [y, m, d] = date.split('-').map(Number)
  const [h, mi] = time.split(':').map(Number)
  return Date.UTC(y, m - 1, d, h, mi)
}

export const addDays = (day: string, days: number) => new Date(utcOf(day) + days * 86_400_000).toISOString().slice(0, 10)
export const addMinutes = (key: string, minutes: number) => new Date(utcOf(key) + minutes * 60_000).toISOString().slice(0, 16)
export const minutesBetween = (from: string, to: string) => (utcOf(to) - utcOf(from)) / 60_000

/** Monday = 0 ... Sunday = 6. */
export const weekday = (day: string) => (new Date(utcOf(day)).getUTCDay() + 6) % 7
/** The Monday of the week holding `day`. */
export const weekStart = (day: string) => addDays(day, -weekday(day))

/** First day to ask the server for: members may not look back past VIEW_BACK_DAYS, so the first days of an old week are cut. */
export const scheduleFrom = (week: string, today: string, manager: boolean) => {
  const earliest = addDays(today, -VIEW_BACK_DAYS)
  return manager || week >= earliest ? week : earliest
}

/** Half-hour starts from `first` to just before `last` (24-hour clock). */
export function halfHours(first: number, last: number): string[] {
  const out: string[] = []
  for (let h = first; h < last; h++) out.push(`${pad(h)}:00`, `${pad(h)}:30`)
  return out
}

/** The half hour that holds `now` in Seoul, as a slot key. */
export function currentSlot(now = new Date()): string {
  const minute = seoulMinute(now)
  return `${minute.slice(0, 14)}${Number(minute.slice(14)) < STEP_MINUTES ? '00' : '30'}`
}

/** Booking lengths (minutes) that fit from `slot`: at most 3 hours, ending by closing time and within the booking horizon. */
export function lengthsFrom(slot: string, now = new Date()): number[] {
  const closing = `${slot.slice(0, 10)}T${pad(CLOSE_HOUR)}:00`
  const horizon = addMinutes(seoulMinute(now), MAX_DAYS_AHEAD * 24 * 60)
  const out: number[] = []
  for (let m = STEP_MINUTES; m <= MAX_MINUTES; m += STEP_MINUTES) {
    const end = addMinutes(slot, m)
    if (end <= closing && end <= horizon) out.push(m)
  }
  return out
}

/**
 * The stretch picked by dragging from `anchor` to `over`, two slots of one day in either order: a start and a length in
 * minutes. It stops before the first slot that is not free, and at the longest booking.
 */
export function stretch(anchor: string, over: string, free: (slot: string) => boolean): { start: string; minutes: number } {
  const step = over < anchor ? -STEP_MINUTES : STEP_MINUTES
  let last = anchor
  let minutes = STEP_MINUTES
  while (last !== over && minutes < MAX_MINUTES && free(addMinutes(last, step))) {
    last = addMinutes(last, step)
    minutes += STEP_MINUTES
  }
  return { start: step < 0 ? last : anchor, minutes }
}

/** Block end times after `start` ("HH:mm"): the same limits as a booking. */
export function endTimesFrom(start: string): string[] {
  const slot = `2000-01-01T${start}`
  const closing = `2000-01-01T${pad(CLOSE_HOUR)}:00`
  const out: string[] = []
  for (let m = STEP_MINUTES; m <= MAX_MINUTES; m += STEP_MINUTES) {
    const end = addMinutes(slot, m)
    if (end <= closing) out.push(end.slice(11))
  }
  return out
}

const DAYS = ['일', '월', '화', '수', '목', '금', '토']
export const dayLabel = (day: string) => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))} (${DAYS[new Date(utcOf(day)).getUTCDay()]})`
export const timeOf = (key: string) => key.slice(11, 16)
