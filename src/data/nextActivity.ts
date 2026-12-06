import type { PublicTimelineActivity } from './activityTimelineMerge'

const seoulDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', dateStyle: 'short' })
const DAY_MS = 86_400_000

export function daysUntilActivity(eventDate: string, now: number) {
  return (Date.parse(eventDate) - Date.parse(seoulDate.format(now))) / DAY_MS
}

export function nextActivity(items: PublicTimelineActivity[], now: number) {
  const candidates = items.flatMap(({ eventDate, resolvedStatus, title }) => {
    if (!eventDate || (resolvedStatus !== 'LIVE' && resolvedStatus !== 'CONFIRMED')) return []
    const days = daysUntilActivity(eventDate, now)
    if (!Number.isFinite(days) || (resolvedStatus === 'CONFIRMED' && days < 0)) return []
    return [{ title, days, live: resolvedStatus === 'LIVE' }]
  })
  return candidates.sort((a, b) => Number(b.live) - Number(a.live) || Math.abs(a.days) - Math.abs(b.days))[0]
}

export function latestCompletedActivity(items: PublicTimelineActivity[], now: number) {
  const validDate = (value: string | null | undefined): value is string => {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
    const instant = Date.parse(`${value}T00:00:00Z`)
    return Number.isFinite(instant) && new Date(instant).toISOString().slice(0, 10) === value
  }
  const completed = items.flatMap(({ id, title, eventDate, endDate, resolvedStatus }) => {
    const completedDate = endDate ?? eventDate
    if (resolvedStatus !== 'DONE' || !title?.trim() || !validDate(eventDate) || !validDate(completedDate) ||
        completedDate < eventDate || daysUntilActivity(completedDate, now) > 0) return []
    return [{ id, title, date: eventDate, completedDate }]
  })
  const latest = completed.sort((a, b) => b.completedDate.localeCompare(a.completedDate) || b.id - a.id)[0]
  return latest && { title: latest.title, date: latest.date }
}
