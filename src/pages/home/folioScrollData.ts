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
