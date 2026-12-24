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
}

/** One month of the three schedules. The grid and every month of the list share these query keys. */
export function useCalendarMonth(year: number, month: number, { member, scheduleItems, showSchool, showExternal, category }: CalendarSources) {
  // The month in Seoul time (the contests are UTC instants), so a contest at 01:00 KST on the 1st is found.
  const monthFrom = new Date(Date.UTC(year, month, 1) - KST_MS).toISOString()
  const monthTo = new Date(Date.UTC(year, month + 1, 1) - KST_MS).toISOString()
  const contests = useQuery({
    queryKey: ['external-contests', monthFrom],
    queryFn: () => listExternalContests(monthFrom, monthTo),
    enabled: member && showExternal,
    staleTime: 5 * 60_000,
    retry: 1,
  })
  const firstDay = toLocalDateString(new Date(year, month, 1))
  const lastDay = toLocalDateString(new Date(year, month + 1, 0))
  // An older server answers 404 (or slowly): the calendar never waits for this and shows no error.
  const school = useQuery({
    queryKey: ['school-events', firstDay],
    queryFn: () => listSchoolEvents(firstDay, lastDay),
    enabled: member && showSchool,
    staleTime: 5 * 60_000,
    retry: false,
  })
  const occurrences = useScheduleOccurrencesQuery(year, month)
  const externalContests = member && showExternal
    ? (contests.data ?? []).filter((contest) => category === 'ALL' || contest.category === category)
    : []
  const calendarMonth = buildCalendarMonth(new Date(year, month, 1))
  const eventsByDay = buildCalendarDayEvents({
    calendarMonth,
    scheduleItems,
    recurringOccurrences: member ? occurrences.data ?? [] : [],
    schoolEvents: member && showSchool && Array.isArray(school.data) ? school.data : [],
    externalContests,
  })
  return { calendarMonth, eventsByDay, externalContests, contests, occurrences }
}
