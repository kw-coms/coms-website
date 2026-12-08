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

function sortDayEvents(eventsByDay) {
  for (const key of Object.keys(eventsByDay)) {
    eventsByDay[key].sort((a, b) => {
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

export function buildCalendarDayEvents({ calendarMonth, scheduleItems = [], recurringOccurrences = [] }: {
  calendarMonth: CalendarMonth
  scheduleItems?: ScheduleItem[]
  recurringOccurrences?: RecurringOccurrence[]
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

  return sortDayEvents(eventsByDay)
}

export function visibleDayEvents(events, limit = 3) {
  const list = Array.isArray(events) ? events : []
  return {
    visible: list.slice(0, limit),
    overflowCount: Math.max(0, list.length - limit),
  }
}

export function buildMonthEventSummary({ eventsByDay = {}, calendarMonth, today = new Date(), limit = 3 }) {
  const todayKey = toLocalDateString(today)
  const seen = new Set()
  const events = Object.values(eventsByDay)
    .flatMap((dayEvents) => Array.isArray(dayEvents) ? dayEvents : [])
    .filter((event) => {
      if (!event?.date) return false
      if (event.date < todayKey) return false
      if (event.range && !event.showTitle) return false
      const key = `${event.sourceType || 'event'}-${event.activityId || event.recurringScheduleId || event.id}-${event.date}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .sort((a, b) => {
      const byDate = (a.date || '').localeCompare(b.date || '')
      if (byDate !== 0) return byDate
      const byTime = (a.startTime || '').localeCompare(b.startTime || '')
      if (byTime !== 0) return byTime
      return (a.title || '').localeCompare(b.title || '')
    })

  return events.slice(0, limit)
}
