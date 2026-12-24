import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { CALENDAR_MAX_YEAR, CALENDAR_MIN_YEAR, WEEKDAY_LONG, listDays, toLocalDateString } from '../../utils/monthlyCalendar'
import { seoulMinute } from '../../utils/bookingTime'
import { useCalendarMonth, type CalendarSources } from './useCalendarMonth'
import { DayRows, type RowOptions } from './CalendarRows'
import { LoadFailure } from './LoadFailure'

// Scrolling alone opens at most this many further months; the button has no limit.
const AUTO_MONTHS = 12

interface Anchor { year: number; month: number; day: number }

interface ListProps {
  anchor: Anchor
  sources: CalendarSources
  loading: boolean
  error: string
  onRetry: () => void
  rows: RowOptions
}

interface MonthProps extends Omit<ListProps, 'anchor'> {
  anchor: Anchor
  offset: number
  includePast: boolean
  includeForward: boolean
  oldest: boolean
}

function ListMonth({ anchor, offset, includePast, includeForward, oldest, sources, loading, error, onRetry, rows }: MonthProps) {
  const first = new Date(anchor.year, anchor.month + offset, 1)
  const year = first.getFullYear()
  const month = first.getMonth()
  const { eventsByDay, calendarMonth, occurrences, contests, schoolFailed, retrySchool } = useCalendarMonth(year, month, sources)
  const today = seoulMinute().slice(0, 10)
  const length = calendarMonth.days.length
  const anchorKey = toLocalDateString(new Date(anchor.year, anchor.month, anchor.day))
  const todayDay = today.startsWith(toLocalDateString(first).slice(0, 8)) ? Number(today.slice(8)) : null

  const busy = loading || occurrences.isLoading || (sources.showExternal && contests.isLoading)
  const failed = Boolean(error) || occurrences.isError
  const past = includePast
    ? listDays(eventsByDay, { from: 1, to: offset === 0 ? anchor.day - 1 : length, carry: oldest, endBefore: anchorKey })
    : []
  const forward = includeForward
    ? listDays(eventsByDay, { from: offset === 0 ? anchor.day : 1, to: length, carry: offset === 0, keepDay: todayDay })
    : []
  const days = busy ? [] : [...past, ...forward]
  const headingId = `cal-list-${year}-${month + 1}`

  return (
    <section className="cal-list-month" aria-labelledby={headingId} aria-busy={busy || undefined} data-month={`${year}-${month + 1}`}>
      {/* The month on screen is already named by the toolbar. */}
      <h2 id={headingId} tabIndex={-1} className={offset === 0 ? 'sr-only' : 'cal-list-heading'}>{year}년 {month + 1}월</h2>
      {busy && <p className="cal-list-state">일정을 불러오는 중입니다.</p>}
      {!busy && failed && (
        <LoadFailure what="일정을" onRetry={() => { onRetry(); occurrences.refetch() }} />
      )}
      {!busy && sources.showSchool && schoolFailed && <LoadFailure what="학교 일정을" onRetry={() => retrySchool()} />}
      {!busy && sources.showExternal && contests.isError && (
        <LoadFailure what="외부 대회를" onRetry={() => contests.refetch()} />
      )}
      {!busy && !failed && days.length === 0 && <p className="cal-list-state">{offset === 0 && !includePast ? '남은 일정이 없어요' : '일정이 없어요'}</p>}
      {days.map(({ day, events }) => {
        const date = toLocalDateString(new Date(year, month, day))
        const isToday = date === today
        return (
          <div key={day} className={`cal-list-day ${isToday ? 'is-today' : ''} ${date < today ? 'is-past' : ''}`} data-date={date}>
            <h3>
              <span className="cal-list-date">{day}</span>
              <span>{WEEKDAY_LONG[new Date(year, month, day).getDay()]}</span>
              {isToday && <em>오늘</em>}
            </h3>
            <div className="cal-list-rows">
              {events.length > 0 ? <DayRows events={events} {...rows} /> : <p className="cal-list-none">일정 없음</p>}
            </div>
          </div>
        )
      })}
    </section>
  )
}

/**
 * Days that have something, from `anchor` on. Further months follow one by one (on scroll or with the button)
 * and earlier ones open under the button at the top, so nothing already on screen moves.
 * Remount (by key) for a new anchor.
 */
export function CalendarListView({ anchor, ...props }: ListProps) {
  const [ahead, setAhead] = useState(0)
  const [past, setPast] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const endRef = useRef<HTMLDivElement>(null)
  const monthIndex = anchor.year * 12 + anchor.month
  const hasNext = monthIndex + ahead < CALENDAR_MAX_YEAR * 12 + 11
  // With the 1st on top there is nothing earlier in the month itself: the first step is the month before.
  const ownPast = anchor.day > 1
  const earliest = past === 0 ? 0 : ownPast ? 1 - past : -past
  const hasPast = monthIndex + earliest > CALENDAR_MIN_YEAR * 12

  useEffect(() => {
    if (!hasNext || ahead >= AUTO_MONTHS) return
    const more = () => {
      const end = endRef.current
      // One month at a time: the next one waits until the last has arrived.
      if (!end || window.scrollY === 0 || rootRef.current?.querySelector('[aria-busy="true"]')) return
      if (end.getBoundingClientRect().top < window.innerHeight + 240) setAhead((count) => (count === ahead ? count + 1 : count))
    }
    window.addEventListener('scroll', more, { passive: true })
    return () => window.removeEventListener('scroll', more)
  }, [ahead, hasNext])

  const showNext = () => {
    flushSync(() => setAhead(ahead + 1))
    // Keyboard and screen reader users land on the month that just arrived; the page does not move.
    const headings = rootRef.current?.querySelectorAll<HTMLElement>('.cal-list-month > h2')
    headings?.[headings.length - 1]?.focus({ preventScroll: true })
  }

  const offsets = Array.from({ length: ahead - earliest + 1 }, (_, index) => earliest + index)
  return (
    <div ref={rootRef} className="cal-list" data-testid="calendar-list">
      {hasPast && <button type="button" className="cal-list-more" onClick={() => setPast(past + 1)}>지난 일정 보기</button>}
      {offsets.map((offset) => (
        <ListMonth
          key={offset}
          {...props}
          anchor={anchor}
          offset={offset}
          includePast={past > 0 && (offset < 0 || (offset === 0 && ownPast))}
          includeForward={offset >= 0}
          oldest={offset === earliest}
        />
      ))}
      <div ref={endRef}>
        {hasNext && <button type="button" className="cal-list-more" onClick={showNext}>다음 달 보기</button>}
      </div>
    </div>
  )
}
