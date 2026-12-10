import type { PublicTimelineActivity } from '../../data/activityTimelineMerge'

// What the folio scroll home says about the club, counted from the public activity timeline the home already fetches.
// Nothing here is typed by hand: an empty timeline gives zeros and an empty list, and the page says so.

export type TimelineSummary = {
  total: number
  done: number
  upcoming: number
  recent: { id: number | string; title: string; kind: string; date: string }[]
}

const validDate = (value: string | null | undefined): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)

export function summarizeTimeline(items: PublicTimelineActivity[] | undefined | null): TimelineSummary {
  const list = Array.isArray(items) ? items : []
  const done = list.filter((item) => item.resolvedStatus === 'DONE')
  const recent = done
    .filter((item) => item.title?.trim())
    .map((item) => ({ id: item.id, title: item.title, kind: item.kindLabel ?? '', date: validDate(item.eventDate) ? item.eventDate : '' }))
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 4)
  return {
    total: list.length,
    done: done.length,
    upcoming: list.filter((item) => item.resolvedStatus === 'CONFIRMED' || item.resolvedStatus === 'PLANNED' || item.resolvedStatus === 'LIVE').length,
    recent,
  }
}

/** The sections of the page, in order: the index and the anchors both read this. */
export const FOLIO_SCROLL_SECTIONS = [
  { id: 'fs-now', label: '지금' },
  { id: 'fs-club', label: '동아리' },
  { id: 'fs-try', label: '직접 풀기' },
  { id: 'fs-made', label: '만든 것' },
  { id: 'fs-join', label: '가입' },
] as const

export type MonthCell = { key: string; month: number; year: number; done: number; ahead: number }

/** Twelve months ending at the later of this month and the last dated activity, each with its finished and upcoming activity counts. */
export function monthStrip(items: PublicTimelineActivity[] | undefined | null, now: Date): MonthCell[] {
  const dated = (Array.isArray(items) ? items : []).filter((item) => validDate(item.eventDate))
  const nowKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  const last = dated.reduce((max, item) => (item.eventDate!.slice(0, 7) > max ? item.eventDate!.slice(0, 7) : max), nowKey)
  let year = Number(last.slice(0, 4))
  let month = Number(last.slice(5, 7))
  const cells: MonthCell[] = []
  for (let i = 0; i < 12; i++) {
    const key = `${year}-${String(month).padStart(2, '0')}`
    const inMonth = dated.filter((item) => item.eventDate!.startsWith(key))
    const done = inMonth.filter((item) => item.resolvedStatus === 'DONE').length
    cells.unshift({ key, month, year, done, ahead: inMonth.length - done })
    month -= 1
    if (month === 0) { month = 12; year -= 1 }
  }
  return cells
}
