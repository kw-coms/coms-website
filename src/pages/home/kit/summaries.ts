import type { PublicTimelineActivity } from '../../../data/activityTimelineMerge'
import { ROADMAP_EDGES, ROADMAP_TRACKS } from '../../study/roadmap/roadmapData'

// What the folio scroll home says about the club, counted from the public timeline and project list the home already fetches.
// A guest's timeline items usually carry a term ("2026 2학기") and a status but no calendar date, so nothing here needs a date:
// an item shows its date when it has one, else its date label, else nothing. An empty list gives zeros and the page says so.

/** The club's founding year, as shown on /about and the 403 room page. */
export const FOUNDED_YEAR = 1969

export type StatusKey = 'live' | 'planned' | 'done'
export type TimelineRow = { id: number | string; title: string; kind: string; status: StatusKey; when: string }
export type TimelineSummary = { total: number; live: number; planned: number; done: number; term: string; rows: TimelineRow[] }

const validDate = (value: string | null | undefined): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
const STATUS: Record<string, StatusKey> = { LIVE: 'live', CONFIRMED: 'planned', PLANNED: 'planned', DONE: 'done' }
export const STATUS_LABEL: Record<StatusKey, string> = { live: '진행 중', planned: '예정', done: '마침' }
const ORDER: Record<StatusKey, number> = { live: 0, planned: 1, done: 2 }

export function summarizeTimeline(items: PublicTimelineActivity[] | undefined | null): TimelineSummary {
  const list = (Array.isArray(items) ? items : []).filter((item) => item?.title?.trim() && STATUS[item.resolvedStatus])
  const rows: TimelineRow[] = list
    .map((item) => ({ id: item.id, title: item.title.trim(), kind: item.kindLabel?.trim() || item.categoryName?.trim() || '', status: STATUS[item.resolvedStatus], when: validDate(item.eventDate) ? item.eventDate : item.dateLabel?.trim() || '' }))
    .sort((a, b) => ORDER[a.status] - ORDER[b.status] || b.when.localeCompare(a.when))
  const terms = new Map<string, number>()
  for (const item of list) if (item.timelineTerm?.trim()) terms.set(item.timelineTerm.trim(), (terms.get(item.timelineTerm.trim()) ?? 0) + 1)
  const term = [...terms].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''
  const count = (status: StatusKey) => rows.filter((row) => row.status === status).length
  return { total: rows.length, live: count('live'), planned: count('planned'), done: count('done'), term, rows }
}

export type CategoryCount = { key: string; name: string; count: number }

/** Projects per category, most first, from the public project list. */
export function projectMix(projects: { category?: string; categoryName?: string }[] | undefined | null): CategoryCount[] {
  const map = new Map<string, CategoryCount>()
  for (const project of Array.isArray(projects) ? projects : []) {
    const key = project?.category || project?.categoryName || ''
    if (!key) continue
    const entry = map.get(key) ?? { key, name: project.categoryName || key, count: 0 }
    entry.count += 1
    map.set(key, entry)
  }
  return [...map.values()].sort((a, b) => b.count - a.count)
}

/** The sections of the page, in order: the index and the anchors both read this. */
export const FOLIO_SCROLL_SECTIONS = [
  { id: 'fs-now', label: '지금' },
  { id: 'fs-club', label: '활동·작품' },
  { id: 'fs-try', label: '직접 풀기' },
  { id: 'fs-learn', label: '배울 것' },
  { id: 'fs-join', label: '가입' },
] as const

// The study map of 04: the five areas and the recommended order are the roadmap's own data (roadmapData.ts), so the map says
// nothing the /study roadmap does not. Only the placement (percent of the map box) is chosen here.
export const MAP_ASPECT = [1000, 600] as const
const MAP_POS: Record<string, [number, number]> = {
  'cs-basics': [7, 14], 'linux-basics': [22, 14], git: [37, 14],
  python: [12, 42], sql: [32, 42], java: [12, 64], c: [32, 64], app: [12, 86], web: [32, 86],
  security: [52, 24], misc: [64, 6], 'log-analysis': [76, 6], forensics: [90, 6],
  'system-hacking': [90, 24], reversing: [68, 44], 'app-hacking': [90, 44], 'web-hacking': [68, 64], pwnable: [90, 62],
  arduino: [60, 90], prompt: [82, 90],
}
/** Group label anchors, in reading order (which is also the DOM order of the map). */
const MAP_GROUPS: [string, number, number][] = [['tools', 0, 2], ['dev', 0, 29], ['security', 46, 2], ['hardware', 54, 77], ['ai', 76, 77]]

export type StudyMap = {
  groups: { id: string; title: string; x: number; y: number; courses: string[] }[]
  pos: Record<string, { x: number; y: number }>
  edges: { from: string; to: string; cross: boolean; why: string }[]
}

export function studyMap(): StudyMap {
  const trackOf = new Map<string, string>()
  for (const track of ROADMAP_TRACKS) for (const id of track.courses) trackOf.set(id, track.id)
  const groups = MAP_GROUPS.map(([id, x, y]) => {
    const track = ROADMAP_TRACKS.find((t) => t.id === id)
    return { id, title: track?.title ?? id, x, y, courses: track?.courses ?? [] }
  })
  const pos = Object.fromEntries(Object.entries(MAP_POS).map(([id, [x, y]]) => [id, { x, y }]))
  const edges = ROADMAP_EDGES.map(([from, to, why]) => ({ from, to, cross: trackOf.get(from) !== trackOf.get(to), why }))
  return { groups, pos, edges }
}
