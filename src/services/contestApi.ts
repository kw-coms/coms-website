import { request } from './apiClient'

export type ExternalContest = {
  source: 'CODEFORCES' | 'CTFTIME'
  title: string
  /** UTC instants, ISO-8601. */
  startAt: string
  endAt: string
  url: string
  category: 'ALGORITHM' | 'CTF'
}

/** Upcoming contests that overlap [from, to) (ISO instants). */
export function listExternalContests(from: string, to: string): Promise<ExternalContest[]> {
  return request(`/api/contests/external?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`)
}

/** The next few upcoming contests, optionally of one category. */
export function nextExternalContests(limit: number, category?: ExternalContest['category']): Promise<ExternalContest[]> {
  return request(`/api/contests/external?limit=${limit}${category ? `&category=${category}` : ''}`)
}

export type SchoolEvent = { title: string; startDate: string; endDate: string; url: string }

/** The university's academic calendar between two dates (YYYY-MM-DD, both inclusive). */
export function listSchoolEvents(from: string, to: string): Promise<SchoolEvent[]> {
  return request(`/api/calendar/school?from=${from}&to=${to}`)
}
