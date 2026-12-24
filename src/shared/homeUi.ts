// Shared building blocks for the home-shell feature sections (activity log,
// club events, club calendar). Extracted verbatim from App.tsx — query keys,
// rich-text sanitizer, date helpers, category labels, shared button class
// strings, and the club-activity data hooks. The rich-text React components
// live in ./RichText. No behavior change.
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { sanitizeHtml } from '../utils/sanitizeHtml'
// Single source of truth: the rich-text URL guard lives in sanitizeHtml.ts.
// Re-exported under the legacy name so existing importers keep working.
export { isSafeUrl as isSafeRichTextUrl } from '../utils/sanitizeHtml'
import { useAuth } from '../contexts/useAuth'
import { ActivityCategory } from '../contract/enums'
import { enumLabels } from '../contract/labels'
import { clubActivityCategories } from '../data/homeContent'
import { listClubActivities, listClubActivityCategories, listScheduleOccurrences } from '../services/clubActivityApi'

export const CLUB_ACTIVITIES_QUERY_KEY = ['app-shell', 'club-activities']
export const CLUB_EVENTS_QUERY_KEY = ['app-shell', 'club-events']
export const CLUB_ACTIVITY_CATEGORIES_QUERY_KEY = ['app-shell', 'club-activity-categories']
export const SCHEDULE_OCCURRENCES_QUERY_KEY = ['app-shell', 'schedule-occurrences']
export const RECURRING_SCHEDULES_QUERY_KEY = ['app-shell', 'recurring-schedules']
export const WEEKDAY_OPTIONS = [
  { value: 'MONDAY', label: '월' },
  { value: 'TUESDAY', label: '화' },
  { value: 'WEDNESDAY', label: '수' },
  { value: 'THURSDAY', label: '목' },
  { value: 'FRIDAY', label: '금' },
  { value: 'SATURDAY', label: '토' },
  { value: 'SUNDAY', label: '일' },
]
export const WEEKDAY_SHORT = {
  MONDAY: '월', TUESDAY: '화', WEDNESDAY: '수', THURSDAY: '목',
  FRIDAY: '금', SATURDAY: '토', SUNDAY: '일',
}
export const SCHEDULE_COLOR_OPTIONS = ['#0071e3', '#34c759', '#ff9f0a', '#8e5cf7', '#ff3b30', '#00a7c7']
export const DEFAULT_SCHEDULE_COLOR = SCHEDULE_COLOR_OPTIONS[0]
export const RICH_TEXT_FONT_OPTIONS = [
  { value: 'Pretendard Variable', label: 'Pretendard' },
  { value: 'Noto Sans KR', label: 'Noto Sans KR' },
  { value: 'IBM Plex Sans KR', label: 'IBM Plex Sans KR' },
  { value: 'Nanum Gothic', label: 'Nanum Gothic' },
  { value: 'Gowun Dodum', label: 'Gowun Dodum' },
  { value: 'Nanum Myeongjo', label: 'Nanum Myeongjo' },
]

export const solidActionBtnClass = 'apple-action-primary inline-flex min-h-10 items-center justify-center px-5 py-2.5 text-sm disabled:cursor-wait disabled:opacity-60'
export const ghostActionBtnClass = 'apple-action-secondary inline-flex min-h-10 items-center justify-center px-5 py-2.5 text-sm disabled:cursor-wait disabled:opacity-60'

export function buildCalendarMonth(referenceDate = new Date()) {
  const year = referenceDate.getFullYear()
  const month = referenceDate.getMonth()
  const firstDay = new Date(year, month, 1)
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const leadingBlanks = (firstDay.getDay() + 6) % 7
  const trailingBlanks = (7 - ((leadingBlanks + daysInMonth) % 7)) % 7
  return {
    title: `${year}년 ${month + 1}월`,
    year,
    month,
    days: Array.from({ length: daysInMonth }, (_, index) => index + 1),
    leadingBlanks,
    trailingBlanks,
  }
}

export function parseLocalDate(value) {
  if (typeof value !== 'string') return null
  const [year, month, day] = value.split('-').map(Number)
  if (!year || !month || !day) return null
  return new Date(year, month - 1, day)
}

export function formatActivityDate(value) {
  const date = parseLocalDate(value)
  if (!date) return value || '날짜 미정'
  return `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getDate()).padStart(2, '0')}`
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function plainTextToRichHtml(value) {
  const text = String(value || '')
  if (!text.trim()) return ''
  return text
    .split(/\n{2,}/)
    .map((paragraph) => `<p>${paragraph.split('\n').map(escapeHtml).join('<br>')}</p>`)
    .join('')
}

// Thin wrapper over the unified sanitizer. Plain-text input (no HTML tags) is
// first promoted to paragraph markup, then handed to the single source of
// truth via the shared 'richText' profile. No bespoke DOM-walking or
// duplicated URL/style guards live here anymore.
export function sanitizeRichTextHtml(value) {
  const raw = String(value || '')
  if (!raw.trim()) return ''
  const html = /<[a-z][\s\S]*>/i.test(raw) ? raw : plainTextToRichHtml(raw)
  return sanitizeHtml(html, { profile: 'richText' })
}

function richTextToPlainText(value) {
  const raw = String(value || '')
  if (!raw.trim()) return ''
  if (typeof document === 'undefined') return raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  const div = document.createElement('div')
  div.innerHTML = sanitizeRichTextHtml(raw)
  return (div.textContent || '').replace(/\s+/g, ' ').trim()
}

/** Plain text, one entry per paragraph, list item or line. Read whole: half a tag would show up as text. */
export function richTextLines(value): string[] {
  const div = document.createElement('div')
  div.innerHTML = sanitizeRichTextHtml(value)
  for (const end of div.querySelectorAll('br, p, div, li, h1, h2, h3, h4, h5, h6, blockquote')) end.after('\n')
  return div.textContent.split('\n').map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean)
}

export function isRichTextBlank(value) {
  return richTextToPlainText(value).length === 0
}

export function normalizeRichTextForSubmit(value) {
  const html = sanitizeRichTextHtml(value)
  return isRichTextBlank(html) ? '' : html.trim()
}

export { richTextToPlainText }

// Categories are admin-managed (DB-backed). Prefer the server-provided display
// name; fall back to the legacy hardcoded labels for any cached/older payloads.
// Keys bound to the canonical ClubActivity.Category enum (drift-guarded).
const ACTIVITY_CATEGORY_LABELS = enumLabels(ActivityCategory, {
  [ActivityCategory.GENERAL]: '일반',
  [ActivityCategory.SEMINAR]: '세미나',
  [ActivityCategory.STUDY]: '스터디',
  [ActivityCategory.PROJECT]: '프로젝트',
  [ActivityCategory.MEETING]: '회의',
  [ActivityCategory.RECRUIT]: '모집',
  [ActivityCategory.EVENT]: '행사',
  [ActivityCategory.MT]: 'MT',
  [ActivityCategory.ACHIEVEMENT]: '성과',
})

export function categoryLabel(value, fallbackName) {
  if (fallbackName) return fallbackName
  return ACTIVITY_CATEGORY_LABELS[value] || value || '일반'
}

// Shared loader for the two club-activity surfaces (activity log + calendar).
// Both read the full list and prepend optimistically after a create, so they
// share one cache entry — a create in one view refreshes the other for free.
/** `fresh`: ask the server again on mount even when the list in memory is recent; `refreshed` says it has answered. */
export function useClubActivities(loadErrorMessage, { fresh = false } = {}) {
  const { user, loading: authLoading } = useAuth()
  const queryClient = useQueryClient()

  const query = useQuery({
    queryKey: CLUB_ACTIVITIES_QUERY_KEY,
    queryFn: async () => {
      const data = await listClubActivities()
      return Array.isArray(data) ? data : []
    },
    enabled: Boolean(user) && !authLoading,
    ...(fresh && { refetchOnMount: 'always' as const }),
  })

  const records = query.data ?? null
  const loading = Boolean(user && records === null && !query.error)
  const loadError = query.error ? (query.error.message || loadErrorMessage) : ''

  const prependActivity = (created) => {
    queryClient.setQueryData(CLUB_ACTIVITIES_QUERY_KEY, (prev) => [created, ...(Array.isArray(prev) ? prev : [])])
  }

  const mergeActivity = (updated) => {
    queryClient.setQueryData(CLUB_ACTIVITIES_QUERY_KEY, (prev) =>
      (Array.isArray(prev) ? prev : []).map((item) => (item.id === updated.id ? { ...item, ...updated } : item)),
    )
  }

  const removeActivity = (id) => {
    queryClient.setQueryData(CLUB_ACTIVITIES_QUERY_KEY, (prev) =>
      (Array.isArray(prev) ? prev : []).filter((item) => item.id !== id),
    )
  }

  return { user, authLoading, records, loading, loadError, refreshed: query.isFetchedAfterMount, retry: query.refetch, prependActivity, mergeActivity, removeActivity }
}

// Admin-managed club-activity categories. Falls back to the static list so the
// dropdowns still render if the categories endpoint is unavailable.
export function useClubActivityCategories() {
  const { user, loading: authLoading } = useAuth()
  const query = useQuery({
    queryKey: CLUB_ACTIVITY_CATEGORIES_QUERY_KEY,
    queryFn: async () => {
      const data = await listClubActivityCategories()
      return Array.isArray(data) ? data : []
    },
    enabled: Boolean(user) && !authLoading,
  })
  const categories = query.data && query.data.length > 0
    ? query.data
    : clubActivityCategories.map(([key, name], position) => ({ key, name, position }))
  return categories
}

// Expanded recurring-schedule occurrences for the visible month (year/month).
export function useScheduleOccurrences(year, month) {
  return useScheduleOccurrencesQuery(year, month).data ?? []
}

export function useScheduleOccurrencesQuery(year, month) {
  const { user, loading: authLoading } = useAuth()
  const query = useQuery({
    queryKey: [...SCHEDULE_OCCURRENCES_QUERY_KEY, year, month],
    queryFn: async () => {
      const data = await listScheduleOccurrences(year, month + 1)
      return Array.isArray(data) ? data : []
    },
    enabled: Boolean(user) && !authLoading,
  })
  return query
}
