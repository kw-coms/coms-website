import { useQuery } from '@tanstack/react-query'
import { listExternalContests, listSchoolEvents } from '../../services/contestApi'
import { buildCalendarDayEvents, toLocalDateString } from '../../utils/monthlyCalendar'
import { buildCalendarMonth, useScheduleOccurrencesQuery } from '../../shared/homeUi'

const KST_MS = 9 * 3_600_000

export interface CalendarSources {
  member: boolean
  scheduleItems: any[]
  showSchool: boolean
  showExternal: boolean
  category: string
  /** The month on screen fetches contests even when they are off, to say how many there are. */
  countContests?: boolean
}

/** One month of the three schedules. The grid and every month of the list share these query keys. */
export function useCalendarMonth(year: number, month: number, { member, scheduleItems, showSchool, showExternal, category, countContests = false }: CalendarSources) {
  // The month in Seoul time (the contests are UTC instants), so a contest at 01:00 KST on the 1st is found.
  const monthFrom = new Date(Date.UTC(year, month, 1) - KST_MS).toISOString()
  const monthTo = new Date(Date.UTC(year, month + 1, 1) - KST_MS).toISOString()
  const contests = useQuery({
    queryKey: ['external-contests', monthFrom],
    queryFn: () => listExternalContests(monthFrom, monthTo),
    enabled: member && (showExternal || countContests),
    staleTime: 5 * 60_000,
    retry: 1,
  })
  const firstDay = toLocalDateString(new Date(year, month, 1))
  const lastDay = toLocalDateString(new Date(year, month + 1, 0))
  // The calendar never waits for this. A server without the endpoint (404) is not a failure to show.
  const school = useQuery({
    queryKey: ['school-events', firstDay],
    queryFn: () => listSchoolEvents(firstDay, lastDay),
    enabled: member && showSchool,
    staleTime: 5 * 60_000,
    retry: false,
  })
  const occurrences = useScheduleOccurrencesQuery(year, month)
  const matching = member ? (contests.data ?? []).filter((contest) => category === 'ALL' || contest.category === category) : []
  const externalContests = showExternal ? matching : []
  const calendarMonth = buildCalendarMonth(new Date(year, month, 1))
  const eventsByDay = buildCalendarDayEvents({
    calendarMonth,
    scheduleItems,
    recurringOccurrences: member ? occurrences.data ?? [] : [],
    schoolEvents: member && showSchool && Array.isArray(school.data) ? school.data : [],
    externalContests,
  })
  const schoolFailed = school.isError && (school.error as { status?: number }).status !== 404
  return { calendarMonth, eventsByDay, contestCount: matching.length, contests, occurrences, schoolFailed, retrySchool: school.refetch }
}
