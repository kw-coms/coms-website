import type { PublicTimelineActivity } from '../../../data/activityTimelineMerge'
import type { AlbumSummary } from '../../../services/albumApi'
import { RECORD_CATEGORIES, type CohortCard, type RecordOverview } from '../../../services/clubRecordApi'
import type { HackathonEventSummary, HackathonStatus } from '../../../services/hackathonApi'
import { ANONYMOUS_SPONSOR_NAME, visibleSponsorGroups, type SponsorTierGroup } from '../../../utils/sponsors'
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

// The study map of 04: the areas and the recommended order are the roadmap's own data (roadmapData.ts), so the map says
// nothing the /study roadmap does not. Only the placement (percent of the map box) is chosen here.
export const MAP_ASPECT = [1000, 700] as const
const MAP_POS: Record<string, [number, number]> = {
  git: [20, 5.5], 'git-intermediate': [44, 5.5], 'linux-basics': [10.5, 17], 'cs-basics': [27.5, 24],
  c: [10, 58], 'c-intermediate': [23.5, 88.5], 'linux-systems': [13.5, 26.5], cpp: [24, 70],
  'cpp-modern': [26, 79.5], web: [7.5, 67.5], 'web-intermediate': [10, 78], 'web-advanced': [11.5, 88.5],
  python: [6.5, 36.5], 'python-intermediate': [24, 34.5], 'python-advanced': [36.5, 34.5], android: [37, 91.5],
  app: [45.5, 72.5], 'app-intermediate': [38, 81.5], sql: [8.5, 46], 'sql-intermediate': [29.5, 44],
  'sql-advanced': [40, 62], java: [41.5, 44], 'java-intermediate': [52.5, 57.5], 'java-advanced': [53.5, 42.5],
  security: [53, 21.5], network: [66.5, 38.5], 'secure-coding': [50.5, 31], crypto: [68, 15.5],
  'crypto-math': [82, 17], misc: [37, 12.5], 'log-analysis': [63.5, 4.5], forensics: [79, 7.5],
  'system-hacking': [83, 26.5], 'app-hacking': [94, 36.5], 'web-hacking': [67.5, 52], reversing: [84.5, 47],
  pwnable: [94, 53.5],
  'algo-basics': [60, 86.5], 'algo-intermediate': [72.5, 91], 'algo-advanced': [78, 82], 'algo-math': [70, 72.5],
  arduino: [90.5, 81.5],
  prompt: [80, 57],
}
/** Group label anchors, in reading order (which is also the DOM order of the map). */
const MAP_GROUPS: [string, number, number][] = [['tools', 3.5, 7.5], ['dev', 18.5, 58], ['security', 31, 6], ['algorithm', 64.5, 62.5], ['hardware', 88.5, 90.5], ['ai', 74, 50.5]]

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

// Optional blocks of a home. Each summarizer returns null when there is nothing to show; a home renders the block only then
// and reserves no space for it. Input is whatever the API sent: anything that is not the expected shape counts as empty.

const list = <T,>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : [])
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

export type AlbumPhotoSummary = { albumId: number; photoId: number; title: string; to: string }
/** The newest public albums' cover photos (an album with no cover has no image and is skipped). `albums` is the /api/albums list. */
export function summarizeAlbums(albums: AlbumSummary[] | undefined | null, max = 6): { photos: AlbumPhotoSummary[]; photoTotal: number } | null {
  const shown = list<AlbumSummary>(albums).filter((a) => a?.publicAlbum && a.coverPhotoId)
  const photos = shown
    .sort((a, b) => (text(b.eventDate) || text(b.createdAt)).localeCompare(text(a.eventDate) || text(a.createdAt)))
    .slice(0, max)
    .map((a) => ({ albumId: a.id, photoId: a.coverPhotoId as number, title: text(a.title), to: `/albums/${a.id}` }))
  return photos.length ? { photos, photoTotal: shown.reduce((n, a) => n + (Number(a.photoCount) || 0), 0) } : null
}

export type RecordRow = { id: number; title: string; date: string; kind: string }
/** Latest approved-and-public records from /api/records (guests only get public ones) and the server's total. */
export function summarizeRecords(overview: RecordOverview | undefined | null, max = 3): { total: number; latest: RecordRow[]; to: string } | null {
  const rows = list<RecordOverview['records'][number]>(overview?.records).filter((r) => text(r?.title))
  const total = Math.max(Number(overview?.stats?.total) || 0, rows.length)
  if (!total) return null
  const kind = new Map<string, string>(RECORD_CATEGORIES.map((c) => [c.value, c.label]))
  const latest = [...rows]
    .sort((a, b) => text(b.awardedOn).localeCompare(text(a.awardedOn)))
    .slice(0, max)
    .map((r) => ({ id: r.id, title: text(r.title), date: text(r.awardedOn), kind: kind.get(r.category) ?? '' }))
  return { total, latest, to: '/records' }
}

/** Generations that have members: "19기부터 60기까지". Generation strings are like "19기"; numbers are read from them. */
export function summarizeCohorts(cohorts: CohortCard[] | undefined | null): { founded: number; oldest: number; newest: number; generations: number; members: number; to: string } | null {
  const withMembers = list<CohortCard>(cohorts).filter((c) => Number(c?.members) > 0)
  const numbers = withMembers.map((c) => parseInt(String(c.generation), 10)).filter(Number.isFinite)
  if (!withMembers.length || !numbers.length) return null
  return { founded: FOUNDED_YEAR, oldest: Math.min(...numbers), newest: Math.max(...numbers), generations: withMembers.length, members: withMembers.reduce((n, c) => n + Number(c.members), 0), to: '/cohorts' }
}

const HACKATHON_LABEL: Record<HackathonStatus, string> = { UPCOMING: '예정', IN_PROGRESS: '진행 중', REVIEWING: '심사 중', DONE: '마침' }
/** The newest hackathon (by year, semester, then id) from /api/hackathon/events. */
export function summarizeHackathon(events: HackathonEventSummary[] | undefined | null): { id: number; title: string; state: string; status: HackathonStatus; to: string } | null {
  const latest = list<HackathonEventSummary>(events)
    .filter((e) => e && text(e.title))
    .sort((a, b) => (Number(b.year) || 0) - (Number(a.year) || 0) || (Number(b.semester) || 0) - (Number(a.semester) || 0) || (Number(b.id) || 0) - (Number(a.id) || 0))[0]
  return latest ? { id: latest.id, title: text(latest.title), state: HACKATHON_LABEL[latest.status] ?? '', status: latest.status, to: `/hackathon/${latest.id}` } : null
}

export type SponsorRow = { name: string; logoUrl: string | null; href: string | null }
/** Visible sponsors from /api/sponsors (tier groups). `logoUrl` is the API path: pass it through `sponsorImageSrc`. `href` is http(s) only. */
export function summarizeSponsors(groups: SponsorTierGroup[] | undefined | null): { count: number; sponsors: SponsorRow[]; to: string } | null {
  // Anonymous sponsors (flag, or the fixed display name) are not shown on a home.
  const sponsors = visibleSponsorGroups(list<SponsorTierGroup>(groups)).flatMap((g) => g.sponsors)
    .filter((s) => !s.anonymous && text(s.name) && text(s.name) !== ANONYMOUS_SPONSOR_NAME)
    .map((s) => ({ name: text(s.name), logoUrl: text(s.logoUrl) || null, href: /^https?:\/\//i.test(text(s.linkUrl)) ? text(s.linkUrl) : null }))
  return sponsors.length ? { count: sponsors.length, sponsors, to: '/sponsors' } : null
}

export type NoticeRow = { id: number | string; title: string; date: string; to: string }
/** The first `max` public notices of /api/notices (the server already puts pinned and newest first). */
export function summarizeNotices(notices: { id: number | string; title: string; createdAt?: string }[] | undefined | null, max = 2): NoticeRow[] | null {
  const rows = list<{ id: number | string; title: string; createdAt?: string }>(notices).filter((n) => n && n.id != null && text(n.title)).slice(0, max)
    .map((n) => ({ id: n.id, title: text(n.title), date: text(n.createdAt), to: `/notices/${encodeURIComponent(n.id)}` }))
  return rows.length ? rows : null
}
