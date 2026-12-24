export const WEEKDAY_SHORT = ['일', '월', '화', '수', '목', '금', '토']
export const WEEKDAY_LONG = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일']

export function parseLocalDate(value) {
  if (typeof value !== 'string') return null
  const [year, month, day] = value.split('-').map(Number)
  if (!year || !month || !day) return null
  return new Date(year, month - 1, day)
}

export function toLocalDateString(date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
}

export function formatTimeLabel(startTime, endTime) {
  if (!startTime) return ''
  return endTime ? `${startTime}~${endTime}` : startTime
}

// Years the calendar's year box offers. The schedule API answers 400 outside 1900–2200, so
// this range has to stay inside that one.
export const CALENDAR_MIN_YEAR = 2000
export const CALENDAR_MAX_YEAR = 2100

// Year-box text -> the year to show, or null while it is not a usable year yet ("", "20",
// "1999", "2026.5"). The box keeps such text as typed and the calendar (with its API
// request) waits for a whole year in range.
export function parseCalendarYear(value) {
  const text = String(value ?? '').trim()
  if (!/^\d+$/.test(text)) return null
  const year = Number(text)
  return year >= CALENDAR_MIN_YEAR && year <= CALENDAR_MAX_YEAR ? year : null
}

function monthBounds(calendarMonth) {
  const monthStart = new Date(calendarMonth.year, calendarMonth.month, 1)
  const monthEnd = new Date(calendarMonth.year, calendarMonth.month, calendarMonth.days.length)
  return { monthStart, monthEnd }
}

function clampRange(startDate, endDate, calendarMonth) {
  const { monthStart, monthEnd } = monthBounds(calendarMonth)
  const visibleStart = startDate > monthStart ? startDate : monthStart
  const visibleEnd = endDate < monthEnd ? endDate : monthEnd
  if (visibleEnd < visibleStart) return null
  return { visibleStart, visibleEnd }
}

function segmentFor(date, startDate, endDate) {
  if (startDate.getTime() === endDate.getTime()) return 'single'
  if (date.getTime() === startDate.getTime()) return 'start'
  if (date.getTime() === endDate.getTime()) return 'end'
  return 'middle'
}

function pushDay(acc, date, event) {
  const day = date.getDate()
  acc[day] = [...(acc[day] || []), event]
}

// The one order everywhere (cells, day panel, list): club, then school, then outside contests.
const groupRank = (event) => (event.external ? 2 : event.sourceType === 'school' ? 1 : 0)

function sortDayEvents(eventsByDay) {
  for (const key of Object.keys(eventsByDay)) {
    eventsByDay[key].sort((a, b) => {
      const byGroup = groupRank(a) - groupRank(b)
      if (byGroup !== 0) return byGroup
      const byTime = (a.startTime || '').localeCompare(b.startTime || '')
      if (byTime !== 0) return byTime
      return (a.title || '').localeCompare(b.title || '')
    })
  }
  return eventsByDay
}

interface CalendarMonth {
  year: number
  month: number
  days: unknown[]
}

interface ScheduleItem {
  kind?: string
  id?: string | number
  title?: string
  description?: string
  categoryName?: string
  eventDate?: string | null
  endDate?: string | null
  startTime?: string
  endTime?: string
  colorHex?: string
}

interface RecurringOccurrence {
  date?: string
  recurringScheduleId?: string | number
  exceptionId?: string | number | null
  title?: string
  startTime?: string
  endTime?: string
  location?: string
  colorHex?: string
  canceled?: boolean
}

interface ExternalContestInput {
  source: string
  title: string
  startAt: string
  endAt: string
  url: string
}

// External contests come as UTC instants; the club shows Seoul time. Shifting by the fixed +9h and
// reading the UTC fields gives the Seoul date and clock without depending on the browser's zone.
const KST_OFFSET_MS = 9 * 3_600_000
export function kstParts(iso: string) {
  const text = new Date(Date.parse(iso) + KST_OFFSET_MS).toISOString()
  return { date: text.slice(0, 10), time: text.slice(11, 16) }
}

export const CONTEST_SOURCE_LABEL: Record<string, string> = { CODEFORCES: 'CF', CTFTIME: 'CTF', ATCODER: 'AC' }

/** An outside contest is in progress between its real start and end instants, whichever day of it is shown. */
export function isExternalOngoing(event: { startInstant?: string; endInstant?: string }, nowMs: number) {
  return nowMs >= Date.parse(event.startInstant ?? '') && nowMs < Date.parse(event.endInstant ?? '')
}

/** "2시간", "1일 6시간", "45분". */
export function formatContestDuration(startAt: string, endAt: string) {
  const minutes = Math.max(0, Math.round((Date.parse(endAt) - Date.parse(startAt)) / 60_000))
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)
  const rest = minutes % 60
  return [days && `${days}일`, hours && `${hours}시간`, rest && `${rest}분`].filter(Boolean).join(' ') || '0분'
}

function addExternalContests(eventsByDay, contests: ExternalContestInput[], calendarMonth: CalendarMonth) {
  contests.forEach((contest) => {
    const start = kstParts(contest.startAt)
    const end = kstParts(contest.endAt)
    // A contest that ends exactly at 00:00 KST does not take the next day: the day range ends one
    // millisecond earlier (exclusive end), while the clock time shown stays the real end.
    const lastMoment = kstParts(new Date(Math.max(Date.parse(contest.startAt), Date.parse(contest.endAt) - 1)).toISOString())
    const startDate = parseLocalDate(start.date)
    const endDate = parseLocalDate(lastMoment.date)
    if (!startDate || !endDate) return
    const clamped = clampRange(startDate, endDate, calendarMonth)
    if (!clamped) return
    const duration = formatContestDuration(contest.startAt, contest.endAt)
    const sourceLabel = CONTEST_SOURCE_LABEL[contest.source] || contest.source
    for (let date = new Date(clamped.visibleStart); date <= clamped.visibleEnd; date.setDate(date.getDate() + 1)) {
      const current = new Date(date)
      const dateKey = toLocalDateString(current)
      pushDay(eventsByDay, current, {
        sourceType: 'external',
        external: true,
        // One key for all day segments of a contest, so agenda lists show a multi-day contest once.
        activityId: `ext:${contest.source}:${contest.url}`,
        id: `external-${contest.source}-${contest.url}-${dateKey}`,
        title: contest.title,
        date: dateKey,
        startDate: toLocalDateString(startDate),
        endDate: toLocalDateString(endDate),
        startTime: start.time,
        endTime: end.time,
        // The real instants: "in progress" compares now against these, not against per-day clock times.
        startInstant: contest.startAt,
        endInstant: contest.endAt,
        timeLabel: `KST ${formatTimeLabel(start.time, end.time)}`,
        duration,
        sourceLabel,
        url: contest.url,
        colorHex: '',
        recurring: false,
        range: startDate.getTime() !== endDate.getTime(),
        segment: segmentFor(current, startDate, endDate),
        showTitle: current.getTime() === clamped.visibleStart.getTime(),
      })
    }
  })
}

/** A school event up to this many days is a band across the grid; a longer one marks only its first and last day. */
export const SCHOOL_BAND_MAX_DAYS = 7

export interface SchoolEventInput {
  title: string
  startDate: string
  /** Inclusive. */
  endDate: string
  url?: string
}

function addSchoolEvents(eventsByDay, schoolEvents: SchoolEventInput[], calendarMonth: CalendarMonth) {
  schoolEvents.forEach((item) => {
    const startDate = parseLocalDate(item.startDate)
    if (!startDate) return
    const endDate = parseLocalDate(item.endDate) || startDate
    const clamped = clampRange(startDate, endDate, calendarMonth)
    if (!clamped) return
    const long = Math.round((endDate.getTime() - startDate.getTime()) / 86_400_000) + 1 > SCHOOL_BAND_MAX_DAYS
    const first = toLocalDateString(startDate)
    const last = toLocalDateString(endDate)
    const activityId = `school:${first}:${last}:${item.title}`
    for (let date = new Date(clamped.visibleStart); date <= clamped.visibleEnd; date.setDate(date.getDate() + 1)) {
      const current = new Date(date)
      const dateKey = toLocalDateString(current)
      pushDay(eventsByDay, current, {
        sourceType: 'school',
        activityId,
        id: `${activityId}-${dateKey}`,
        title: item.title,
        date: dateKey,
        startDate: first,
        endDate: last,
        startTime: '',
        endTime: '',
        url: item.url || '',
        colorHex: '',
        recurring: false,
        range: first !== last,
        segment: segmentFor(current, startDate, endDate),
        showTitle: current.getTime() === clamped.visibleStart.getTime(),
        // What the grid cell prints instead of the band: null keeps the day out of the cell.
        ...(long ? { cellTitle: dateKey === first ? `${item.title} 시작` : dateKey === last ? `${item.title} 끝` : null } : {}),
      })
    }
  })
}

/**
 * What one grid cell draws. Contests are never a bar: they are a count, and only when a line is left over,
 * so a club event is never pushed out by them (or, being first, by a school event).
 */
export function cellEvents(events, limit = 2) {
  const list = Array.isArray(events) ? events : []
  const drawable = list.filter((event) => !event.external && event.cellTitle !== null)
  const { visible, overflowCount } = visibleDayEvents(drawable, limit)
  const contestCount = list.filter((event) => event.external).length
  return { visible, overflowCount, count: drawable.length, contestCount, showContests: contestCount > 0 && visible.length < limit }
}

/**
 * The list view's days of one month, between `from` and `to`. A span appears once, on the day it starts.
 * `carry` marks the first section of the list: what started earlier and is still going sits under `from`.
 * `endBefore` (past days) leaves out what is still going, which is already listed there.
 */
export function listDays(eventsByDay, { from, to, carry = false, endBefore = '', keepDay = null }: {
  from: number
  to: number
  carry?: boolean
  endBefore?: string
  keepDay?: number | null
}) {
  const days: { day: number; events: any[] }[] = []
  for (let day = from; day <= to; day += 1) {
    const events = (eventsByDay[day] || []).filter((event) => (
      (!event.range || event.date === event.startDate || (carry && day === from))
      && (!endBefore || event.endDate < endBefore)
    ))
    if (events.length > 0 || day === keepDay) days.push({ day, events })
  }
  return days
}

export function buildCalendarDayEvents({ calendarMonth, scheduleItems = [], recurringOccurrences = [], schoolEvents = [], externalContests = [] }: {
  calendarMonth: CalendarMonth
  scheduleItems?: ScheduleItem[]
  recurringOccurrences?: RecurringOccurrence[]
  schoolEvents?: SchoolEventInput[]
  externalContests?: ExternalContestInput[]
}) {
  const eventsByDay = {}

  scheduleItems
    .filter((item) => item?.kind === 'SCHEDULE')
    .forEach((item) => {
      const startDate = parseLocalDate(item.eventDate)
      if (!startDate) return
      const endDate = parseLocalDate(item.endDate) || startDate
      const clamped = clampRange(startDate, endDate, calendarMonth)
      if (!clamped) return

      for (let date = new Date(clamped.visibleStart); date <= clamped.visibleEnd; date.setDate(date.getDate() + 1)) {
        const current = new Date(date)
        const dateKey = toLocalDateString(current)
        const segment = segmentFor(current, startDate, endDate)
        pushDay(eventsByDay, current, {
          activityId: item.id,
          sourceType: 'date',
          id: `schedule-${item.id}-${dateKey}`,
          title: item.title,
          // Only what the activity has, so the day panel never prints an empty line.
          ...(item.description ? { description: item.description } : {}),
          ...(item.categoryName ? { categoryName: item.categoryName } : {}),
          date: dateKey,
          startDate: toLocalDateString(startDate),
          endDate: toLocalDateString(endDate),
          startTime: item.startTime || '',
          endTime: item.endTime || '',
          timeLabel: formatTimeLabel(item.startTime, item.endTime),
          colorHex: item.colorHex || '',
          recurring: false,
          range: startDate.getTime() !== endDate.getTime(),
          segment,
          showTitle: current.getTime() === clamped.visibleStart.getTime(),
        })
      }
    })

  recurringOccurrences.forEach((occ) => {
    const date = parseLocalDate(occ.date)
    if (!date) return
    if (date.getFullYear() !== calendarMonth.year || date.getMonth() !== calendarMonth.month) return
    pushDay(eventsByDay, date, {
      recurringScheduleId: occ.recurringScheduleId,
      exceptionId: occ.exceptionId ?? null,
      sourceType: 'recurring',
      id: `recurring-${occ.recurringScheduleId}-${occ.date}`,
      title: occ.title,
      date: occ.date,
      startDate: occ.date,
      endDate: occ.date,
      startTime: occ.startTime || '',
      endTime: occ.endTime || '',
      timeLabel: formatTimeLabel(occ.startTime, occ.endTime),
      location: occ.location || '',
      colorHex: occ.colorHex || '',
      recurring: true,
      canceled: Boolean(occ.canceled),
      range: false,
      segment: 'single',
      showTitle: true,
    })
  })

  addSchoolEvents(eventsByDay, schoolEvents, calendarMonth)
  addExternalContests(eventsByDay, externalContests, calendarMonth)

  return sortDayEvents(eventsByDay)
}

export function visibleDayEvents(events, limit = 3) {
  const list = Array.isArray(events) ? events : []
  return {
    visible: list.slice(0, limit),
    overflowCount: Math.max(0, list.length - limit),
  }
}
