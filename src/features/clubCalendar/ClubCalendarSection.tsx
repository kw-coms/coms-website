import PageHeading from '../../components/PageHeading'
import { useRef, useState, useSyncExternalStore } from 'react'
import { useQuery } from '@tanstack/react-query'
import { confirmDialog } from '../../components/common/ConfirmDialog'
import { Link, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Download, ExternalLink, Trophy } from 'lucide-react'
import { listExternalContests } from '../../services/contestApi'
import { safeContestHref } from '../../utils/contestLinks'
import {
  deleteClubActivity,
  deleteRecurringScheduleException,
  upsertRecurringScheduleException,
} from '../../services/clubActivityApi'
import {
  CALENDAR_MAX_YEAR,
  CALENDAR_MIN_YEAR,
  buildCalendarDayEvents,
  parseCalendarYear,
  visibleDayEvents,
  isExternalOngoing,
} from '../../utils/monthlyCalendar'
import { buildIcsCalendar } from '../../utils/icsExport'
import { showToast } from '../../components/common/Toast'
import { calendarWeekdays, calendarMonthOptions } from '../../data/homeContent'
import {
  SCHEDULE_OCCURRENCES_QUERY_KEY,
  buildCalendarMonth,
  formatActivityDate,
  parseLocalDate,
  useClubActivities,
  useScheduleOccurrences,
} from '../../shared/homeUi'
import { CalendarScheduleComposer } from './CalendarScheduleComposer'
import { CalendarSubscribePanel } from './CalendarSubscribePanel'
import { canManageContent } from '../../utils/roleAccess'
import { seoulMinute } from '../../utils/bookingTime'
import { usePermissions } from '../../contexts/usePermissions'

const PHONE_QUERY = '(max-width: 759px)'
// Phones open a day under its week; wider screens keep it in a panel beside the grid.
function usePhone() {
  return useSyncExternalStore(
    (notify) => {
      const query = window.matchMedia(PHONE_QUERY)
      query.addEventListener('change', notify)
      return () => query.removeEventListener('change', notify)
    },
    () => window.matchMedia(PHONE_QUERY).matches,
    () => false,
  )
}

const EXTERNAL_PREF_KEY = 'coms:calendar:external-contests'
const EXTERNAL_CATEGORY_KEY = 'coms:calendar:external-category'
const readExternalPref = () => {
  try { return localStorage.getItem(EXTERNAL_PREF_KEY) !== 'off' } catch { return true }
}
const readExternalCategory = () => {
  try { const value = localStorage.getItem(EXTERNAL_CATEGORY_KEY); return value === 'ALGORITHM' || value === 'CTF' ? value : 'ALL' } catch { return 'ALL' }
}
const KST_MS = 9 * 3_600_000

const WEEKDAY_SHORT = ['일', '월', '화', '수', '목', '금', '토']
const WEEKDAY_LONG = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일']

function ClubCalendarSection({ compact = false }: { compact?: boolean }) {
  const navigate = useNavigate()
  const phone = usePhone()
  const queryClient = useQueryClient()
  const { user, authLoading, records, loading, loadError, prependActivity, mergeActivity, removeActivity } = useClubActivities('일정을 불러오지 못했습니다.')
  const { permissions } = usePermissions()
  // Opens on the club's (Seoul) month, whatever the browser's time zone.
  const [initialYear, initialMonth] = seoulMinute().split('-').map(Number)
  const error = loadError
  const [selectedYear, setSelectedYear] = useState(initialYear)
  // What is typed in the year box while it is not a usable year yet; null shows selectedYear.
  const [yearDraft, setYearDraft] = useState<string | null>(null)
  const [selectedMonth, setSelectedMonth] = useState(initialMonth - 1)
  const [selectedDay, setSelectedDay] = useState(null)
  const [editingDateSchedule, setEditingDateSchedule] = useState(null)
  const composerRef = useRef<HTMLDivElement>(null)
  const [calendarNotice, setCalendarNotice] = useState('')
  const [calendarActionError, setCalendarActionError] = useState('')
  const [exceptionEditor, setExceptionEditor] = useState(null)
  const [exceptionSaving, setExceptionSaving] = useState(false)

  const [showExternal, setShowExternal] = useState(readExternalPref)
  const [externalCategory, setExternalCategory] = useState(readExternalCategory)
  const toggleExternal = () => {
    const next = !showExternal
    setShowExternal(next)
    try { localStorage.setItem(EXTERNAL_PREF_KEY, next ? 'on' : 'off') } catch { /* private mode: the choice just lasts this visit */ }
  }
  const changeExternalCategory = (value: string) => {
    setExternalCategory(value)
    try { localStorage.setItem(EXTERNAL_CATEGORY_KEY, value) } catch { /* private mode: the choice just lasts this visit */ }
  }
  // The month in Seoul time (the contests are UTC instants), so a contest at 01:00 KST on the 1st is found.
  const monthFrom = new Date(Date.UTC(selectedYear, selectedMonth, 1) - KST_MS).toISOString()
  const monthTo = new Date(Date.UTC(selectedYear, selectedMonth + 1, 1) - KST_MS).toISOString()
  const contestsQuery = useQuery({
    queryKey: ['external-contests', monthFrom],
    queryFn: () => listExternalContests(monthFrom, monthTo),
    enabled: Boolean(user) && showExternal,
    staleTime: 5 * 60_000,
    retry: 1,
  })
  const externalContests = user && showExternal
    ? (contestsQuery.data ?? []).filter((contest) => externalCategory === 'ALL' || contest.category === externalCategory)
    : []

  const occurrences = useScheduleOccurrences(selectedYear, selectedMonth)
  const scheduleItems = (user ? records || [] : []).filter((item) => item.kind === 'SCHEDULE' && item.eventDate)
  const calendarMonth = buildCalendarMonth(new Date(selectedYear, selectedMonth, 1))
  const eventsByDay = buildCalendarDayEvents({
    calendarMonth,
    scheduleItems,
    recurringOccurrences: user ? occurrences : [],
    externalContests,
  })
  const hasAnyEvent = Object.values(eventsByDay).some((list) => Array.isArray(list) && list.length > 0)
  const isLocked = !authLoading && !user
  const isAdmin = canManageContent(permissions)
  // On its own page (/monthly-calendar) this is the only page-level heading, so it is the
  // <h1>; embedded in the home page (compact), which has its own <h1>, it stays an <h2>.
  const Heading = compact ? 'h2' : PageHeading
  const MonthHeading = compact ? 'h3' : 'h2'
  // The club runs on Seoul time: "today" and "진행 중" must not follow the browser's own time zone.
  const [seoulDay, nowHhmm] = seoulMinute().split('T')
  const [nowYear, nowMonth, nowDate] = seoulDay.split('-').map(Number)
  const todayDay = nowYear === selectedYear && nowMonth - 1 === selectedMonth ? nowDate : null
  // The panel always shows a day: the one picked, else today when the month is on screen, else the 1st.
  const activeDay = selectedDay ?? todayDay ?? 1
  const activeDayEvents = eventsByDay[activeDay] || []
  const activeDate = new Date(selectedYear, selectedMonth, activeDay)
  const isActiveToday = todayDay === activeDay
  const prevMonthLength = new Date(selectedYear, selectedMonth, 0).getDate()
  // A multi-day event is one line in "remaining" lists: only the first day that passes `keep`
  // counts, so a range that began before the month (or before today) is still listed once.
  // A range already in the picked day's panel is not listed again under a later day.
  const groupsWhere = (keep) => {
    const seenRanges = new Set(activeDayEvents.filter((event) => event.range).map((event) => event.activityId))
    return calendarMonth.days
      .filter(keep)
      .map((day) => ({
        day,
        events: (eventsByDay[day] || []).filter((event) => {
          if (!event.range) return true
          if (seenRanges.has(event.activityId)) return false
          seenRanges.add(event.activityId)
          return true
        }),
      }))
      .filter((group) => group.events.length > 0)
  }
  // "Left this month" counts from today, whatever day is picked, so picking a past day never
  // lists past events as still to come. A past month has nothing left; a later month, all of it.
  const monthIndex = selectedYear * 12 + selectedMonth
  const nowMonthIndex = nowYear * 12 + nowMonth - 1
  const leftFrom = monthIndex < nowMonthIndex ? Infinity : (todayDay ?? 1)
  const remainingGroups = groupsWhere((day) => day >= leftFrom && day !== activeDay)
  // The empty-day shortcut points at the next event after the picked day.
  const nextGroup = groupsWhere((day) => day > activeDay)[0]
  const dayKey = `${selectedYear}-${selectedMonth}-${activeDay}`

  const clearDayMessages = () => {
    setCalendarNotice('')
    setCalendarActionError('')
    setExceptionEditor(null)
  }

  const updateSelectedYear = (value) => {
    const nextYear = parseCalendarYear(value)
    // Unfinished text ("", "20", "1999") stays in the box as typed and the calendar waits for
    // a usable year. Clamping every keystroke into 2000–2100 rewrote the box mid-typing
    // ("2" became 2000, the next digit 2100), so a year could not be typed at all.
    setYearDraft(nextYear === null ? value : null)
    if (nextYear === null) return
    clearDayMessages()
    setSelectedDay(null)
    setSelectedYear(nextYear)
  }

  // Previous / next month, rolling the year over, inside the years the calendar supports.
  const goToMonth = (offset: number) => {
    const target = new Date(selectedYear, selectedMonth + offset, 1)
    if (target.getFullYear() < CALENDAR_MIN_YEAR || target.getFullYear() > CALENDAR_MAX_YEAR) return
    setYearDraft(null)
    clearDayMessages()
    setSelectedDay(null)
    setSelectedYear(target.getFullYear())
    setSelectedMonth(target.getMonth())
  }

  const goToToday = () => {
    setYearDraft(null)
    setSelectedYear(nowYear)
    setSelectedMonth(nowMonth - 1)
    // On the home card a selected day opens its schedule; 오늘 only brings the month back.
    setSelectedDay(compact ? null : nowDate)
  }

  // Arrow keys move between the day numbers (a week per row); Tab still reaches every event.
  const moveBetweenDays = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement
    const current = Number(target.dataset?.day)
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key]
    if (!current || !step) return
    const next = current + step
    if (next < 1 || next > calendarMonth.days.length) return
    event.preventDefault()
    event.currentTarget.querySelector<HTMLElement>(`[data-day="${next}"]`)?.focus()
  }

  const selectCalendarDay = (day) => {
    if (day !== activeDay) clearDayMessages()
    setSelectedDay(day)
  }

  const refreshOccurrences = () => {
    queryClient.invalidateQueries({ queryKey: SCHEDULE_OCCURRENCES_QUERY_KEY })
  }

  const handleDateCreated = (created) => {
    prependActivity(created)
    const createdDate = parseLocalDate(created.eventDate)
    if (createdDate) {
      setYearDraft(null)
      setSelectedYear(createdDate.getFullYear())
      setSelectedMonth(createdDate.getMonth())
      setSelectedDay(createdDate.getDate())
    }
  }

  const handleDateUpdated = (updated) => {
    mergeActivity(updated)
    setEditingDateSchedule(null)
    const updatedDate = parseLocalDate(updated.eventDate)
    if (updatedDate) {
      setYearDraft(null)
      setSelectedYear(updatedDate.getFullYear())
      setSelectedMonth(updatedDate.getMonth())
      setSelectedDay(updatedDate.getDate())
    }
  }

  const startDateEdit = (event) => {
    const activity = scheduleItems.find((item) => item.id === event.activityId)
    if (!activity) return
    setEditingDateSchedule(activity)
    // the form sits under the calendar: bring it into view once it shows this schedule
    requestAnimationFrame(() => composerRef.current?.scrollIntoView({ block: 'nearest' }))
    setCalendarNotice('')
    setCalendarActionError('')
  }

  const deleteDateSchedule = async (event) => {
    if (!event.activityId) return
    if (!(await confirmDialog({ message: `'${event.title}' 날짜 일정을 삭제할까요?`, tone: 'danger' }))) return
    setCalendarNotice('')
    setCalendarActionError('')
    try {
      await deleteClubActivity(event.activityId)
      removeActivity(event.activityId)
      setEditingDateSchedule(null)
      setCalendarNotice('날짜 일정을 삭제했습니다.')
    } catch (err) {
      setCalendarActionError(err.message || '날짜 일정을 삭제하지 못했습니다.')
    }
  }

  const cancelRecurringOccurrence = async (event) => {
    setExceptionSaving(true)
    setCalendarNotice('')
    setCalendarActionError('')
    try {
      await upsertRecurringScheduleException(event.recurringScheduleId, event.date, {
        canceled: true,
        startTime: null,
        endTime: null,
      })
      refreshOccurrences()
      setCalendarNotice('이번 주 정기 일정을 취소 처리했습니다.')
    } catch (err) {
      setCalendarActionError(err.message || '정기 일정 예외를 저장하지 못했습니다.')
    } finally {
      setExceptionSaving(false)
    }
  }

  const clearRecurringException = async (event) => {
    setExceptionSaving(true)
    setCalendarNotice('')
    setCalendarActionError('')
    try {
      await deleteRecurringScheduleException(event.recurringScheduleId, event.date)
      refreshOccurrences()
      setExceptionEditor(null)
      setCalendarNotice('이번 주 예외를 해제했습니다.')
    } catch (err) {
      setCalendarActionError(err.message || '정기 일정 예외를 해제하지 못했습니다.')
    } finally {
      setExceptionSaving(false)
    }
  }

  const startExceptionEdit = (event) => {
    setExceptionEditor({
      eventId: event.id,
      startTime: event.startTime || '',
      endTime: event.endTime || '',
    })
    setCalendarNotice('')
    setCalendarActionError('')
  }

  const saveExceptionEdit = async (event) => {
    if (!exceptionEditor) return
    if (exceptionEditor.startTime && exceptionEditor.endTime && exceptionEditor.endTime < exceptionEditor.startTime) {
      setCalendarActionError('종료 시간은 시작 시간 이후여야 합니다.')
      return
    }
    setExceptionSaving(true)
    setCalendarNotice('')
    setCalendarActionError('')
    try {
      await upsertRecurringScheduleException(event.recurringScheduleId, event.date, {
        canceled: false,
        startTime: exceptionEditor.startTime || null,
        endTime: exceptionEditor.endTime || null,
      })
      refreshOccurrences()
      setExceptionEditor(null)
      setCalendarNotice('이번 주 정기 일정 시간을 변경했습니다.')
    } catch (err) {
      setCalendarActionError(err.message || '정기 일정 시간을 변경하지 못했습니다.')
    } finally {
      setExceptionSaving(false)
    }
  }

  // One quiet line under a row's title, from what the event actually has.
  const eventSubtitle = (event) => {
    if (event.external) {
      const when = event.range && event.startDate !== event.endDate
        ? `${formatActivityDate(event.startDate)} ~ ${formatActivityDate(event.endDate)}`
        : ''
      return ['외부 대회', event.sourceLabel, `${event.duration} 진행`, when].filter(Boolean).join(' · ')
    }
    const first = parseLocalDate(event.startDate)
    const last = parseLocalDate(event.endDate)
    const range = event.range && first && last && event.startDate !== event.endDate
      ? `${first.getMonth() + 1}월 ${first.getDate()}일 ~ ${first.getMonth() === last.getMonth() ? '' : `${last.getMonth() + 1}월 `}${last.getDate()}일`
      : ''
    const weekly = event.recurring ? `매주 ${WEEKDAY_SHORT[parseLocalDate(event.date)?.getDay() ?? 0]}` : ''
    return [event.location, event.categoryName, weekly, range, event.canceled ? '취소됨' : ''].filter(Boolean).join(' · ')
  }

  const isOngoing = (event) => isActiveToday && !event.canceled && (event.external
    ? isExternalOngoing(event, Date.parse(`${seoulDay}T${nowHhmm}:00+09:00`))
    : Boolean(event.startTime && event.endTime) && event.startTime <= nowHhmm && nowHhmm < event.endTime)

  const renderTime = (event) => {
    if (event.external) {
      return (
        <>
          <strong>{event.startTime}</strong>
          <span>KST</span>
        </>
      )
    }
    if (!event.startTime) return <strong>종일</strong>
    const deadline = !event.endTime && event.startTime >= '23:00'
    return (
      <>
        <strong>{event.startTime}</strong>
        {event.endTime ? <span>{event.endTime}</span> : deadline ? <span>마감</span> : null}
      </>
    )
  }

  const renderAgendaRow = (event, { manage = false } = {}) => (
    <li
      key={`agenda-${event.id}`}
      className={`cal-row ${event.external ? 'cal-row-external' : ''} ${event.canceled ? 'cal-row-canceled' : ''}`}
      style={event.colorHex ? { '--calendar-event-color': event.colorHex } as React.CSSProperties : undefined}
    >
      <div className="cal-row-time">{renderTime(event)}</div>
      <div className="cal-row-body">
        <p className="cal-row-title">
          <strong>{event.title}</strong>
          {isOngoing(event) && <span className="cal-row-now">진행 중</span>}
        </p>
        {eventSubtitle(event) && <p className="cal-row-sub">{eventSubtitle(event)}</p>}
        {event.description && <p className="cal-row-desc">{event.description}</p>}
        {event.external && safeContestHref(event.url) && (
          <a href={safeContestHref(event.url) ?? undefined} target="_blank" rel="noopener noreferrer" className="calendar-external-link">
            <ExternalLink size={13} aria-hidden="true" />
            대회 페이지 열기 (새 탭)
          </a>
        )}
        {manage && isAdmin && !event.recurring && !event.external && (
          <div className="cal-row-actions">
            <button type="button" onClick={() => startDateEdit(event)}>날짜 일정 수정 시작</button>
            <button type="button" className="is-danger" onClick={() => deleteDateSchedule(event)}>날짜 일정 삭제</button>
          </div>
        )}
        {manage && isAdmin && event.recurring && !event.external && (
          <div className="cal-row-actions">
            {!event.canceled && (
              <button type="button" onClick={() => cancelRecurringOccurrence(event)} disabled={exceptionSaving}>이번 일정 취소</button>
            )}
            <button type="button" onClick={() => startExceptionEdit(event)} disabled={exceptionSaving}>시간 변경</button>
            {(event.exceptionId || event.canceled) && (
              <button type="button" className="is-danger" onClick={() => clearRecurringException(event)} disabled={exceptionSaving}>예외 해제</button>
            )}
          </div>
        )}
        {manage && exceptionEditor?.eventId === event.id && (
          <div className="calendar-exception-editor">
            <label>
              <span>예외 시작 시간</span>
              <input
                type="time"
                value={exceptionEditor.startTime}
                onChange={(changeEvent) => setExceptionEditor((prev) => ({ ...prev, startTime: changeEvent.target.value }))}
              />
            </label>
            <label>
              <span>예외 종료 시간</span>
              <input
                type="time"
                value={exceptionEditor.endTime}
                onChange={(changeEvent) => setExceptionEditor((prev) => ({ ...prev, endTime: changeEvent.target.value }))}
              />
            </label>
            <button type="button" onClick={() => saveExceptionEdit(event)} disabled={exceptionSaving}>
              시간 변경 저장
            </button>
          </div>
        )}
      </div>
    </li>
  )

  const exportCalendarIcs = () => {
    // Flatten the visible month, dropping canceled occurrences and the
    // duplicated middle/end segments of multi-day ranges (kept only on the
    // showTitle day) so each event becomes a single VEVENT.
    const events = Object.values(eventsByDay)
      .flatMap((dayEvents) => (Array.isArray(dayEvents) ? dayEvents : []))
      .filter((event) => !event.external && !event.canceled && !(event.range && !event.showTitle))

    if (events.length === 0) {
      showToast({ message: '내보낼 일정이 없습니다.', tone: 'default' })
      return
    }

    const ics = buildIcsCalendar(events, { calendarName: `COM's 동아리 일정 · ${calendarMonth.title}` })
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `coms-calendar-${selectedYear}-${String(selectedMonth + 1).padStart(2, '0')}.ics`
    document.body.appendChild(anchor)
    anchor.click()
    document.body.removeChild(anchor)
    URL.revokeObjectURL(url)
    showToast({ message: `${calendarMonth.title} 일정 ${events.length}개를 .ics로 내보냈습니다.`, tone: 'success' })
  }

  const renderDayPanel = (expanded: boolean) => {
    return (
      <div className="cal-panel-body" key={dayKey}>
        <header className="cal-panel-head">
          <span className="cal-panel-day">{activeDay}</span>
          <span className="cal-panel-meta">
            {WEEKDAY_LONG[activeDate.getDay()]}{activeDayEvents.length > 0 ? ` · 일정 ${activeDayEvents.length}개` : ''}
          </span>
        </header>
        <div className="cal-panel-scroll" tabIndex={expanded ? undefined : 0} role={expanded ? undefined : 'group'} aria-label={expanded ? undefined : '선택한 날의 일정과 이번 달 남은 일정'}>
        <div className="cal-panel-days">
          {activeDayEvents.length > 0 ? (
            <ul className="cal-rows">{activeDayEvents.map((event) => renderAgendaRow(event, { manage: true }))}</ul>
          ) : loading ? (
            <div className="cal-panel-empty"><p>일정을 불러오는 중입니다.</p></div>
          ) : error ? (
            <div className="cal-panel-empty"><p>{error}</p></div>
          ) : (
            <div className="cal-panel-empty">
              <p>이 날은 일정이 없어요</p>
              {nextGroup && (
                <button type="button" onClick={() => selectCalendarDay(nextGroup.day)}>
                  다음 일정: {selectedMonth + 1}월 {nextGroup.day}일 {nextGroup.events[0].title}
                </button>
              )}
            </div>
          )}
        </div>
        {!expanded && remainingGroups.length > 0 && (
          <section className="cal-remaining" aria-label="이번 달 남은 일정">
            <h3>이번 달 남은 일정</h3>
            {remainingGroups.map((group) => (
              <div key={group.day} className="cal-remaining-group">
                <h4>{selectedMonth + 1}월 {group.day}일 {WEEKDAY_SHORT[new Date(selectedYear, selectedMonth, group.day).getDay()]}</h4>
                <ul className="cal-rows">{group.events.map((event) => renderAgendaRow(event))}</ul>
              </div>
            ))}
          </section>
        )}
        </div>
        {(calendarNotice || calendarActionError) && (
          <p className={`calendar-day-detail-message ${calendarActionError ? 'is-error' : ''}`}>
            {calendarActionError || calendarNotice}
          </p>
        )}
      </div>
    )
  }

  const gridCells = [
    ...Array.from({ length: calendarMonth.leadingBlanks }, (_, index) => (
      <div key={`leading-${index}`} className="cal-day cal-day-outside" aria-hidden="true">
        <span className="cal-day-number">{prevMonthLength - calendarMonth.leadingBlanks + index + 1}</span>
      </div>
    )),
    ...calendarMonth.days.map((day) => {
      const dayEvents = eventsByDay[day] || []
      const { visible, overflowCount } = visibleDayEvents(dayEvents, 2)
      const column = (calendarMonth.leadingBlanks + day - 1) % 7
      const isSelected = !isLocked && (compact ? selectedDay === day : activeDay === day)
      return (
        <div key={day} className={`cal-day ${dayEvents.length ? 'cal-day-active' : ''} ${dayEvents.length > 2 ? 'cal-day-many' : ''} ${isSelected ? 'cal-day-selected' : ''} ${todayDay === day ? 'cal-day-today' : ''} ${column >= 5 ? 'cal-day-weekend' : ''}`}>
          <button
            type="button"
            className="cal-day-number"
            onClick={() => (compact ? (isLocked ? navigate('/monthly-calendar') : setSelectedDay(selectedDay === day ? null : day)) : isLocked ? undefined : selectCalendarDay(day))}
            aria-label={`${day}일 일정 보기`}
            aria-describedby={dayEvents.length > 0 ? `cal-day-count-${day}` : undefined}
            aria-pressed={isSelected}
            aria-current={todayDay === day ? 'date' : undefined}
            data-day={day}
          >
            {day}
          </button>
          {dayEvents.length > 0 && <span id={`cal-day-count-${day}`} className="sr-only">일정 {dayEvents.length}개</span>}
          <div className="cal-events" aria-hidden="true">
            {visible.map((event) => (
              <span
                key={event.id}
                className={`cal-event ${event.external ? 'cal-event-external' : ''} ${event.range ? `cal-event-range cal-event-range-${event.segment}` : ''} ${event.range && column === 0 && event.segment !== 'start' ? 'cal-event-wrap' : ''} ${event.range && (event.showTitle || column === 0) ? 'cal-event-labeled' : ''} ${event.recurring ? 'cal-event-recurring' : ''} ${event.canceled ? 'cal-event-canceled' : ''}`}
                style={event.colorHex ? { '--calendar-event-color': event.colorHex } as React.CSSProperties : undefined}
              >
                {event.external && event.showTitle && <b className="calendar-source-badge">{event.sourceLabel}</b>}
                {event.showTitle || (event.range && column === 0) ? event.title : ''}
              </span>
            ))}
            {overflowCount > 0 && !compact && <span className="cal-day-more">+{overflowCount}</span>}
          </div>
          {dayEvents.length > 2 && <span className="cal-day-count" aria-hidden="true">{dayEvents.length}</span>}
        </div>
      )
    }),
    ...Array.from({ length: calendarMonth.trailingBlanks }, (_, index) => (
      <div key={`trailing-${index}`} className="cal-day cal-day-outside" aria-hidden="true">
        <span className="cal-day-number">{index + 1}</span>
      </div>
    )),
  ]
  if (phone && !compact && !isLocked) {
    const activeIndex = calendarMonth.leadingBlanks + activeDay - 1
    gridCells.splice((Math.floor(activeIndex / 7) + 1) * 7, 0, (
      <section
        key="expanded-day"
        className="cal-expand"
        aria-label="선택한 날짜의 일정"
        data-testid="calendar-agenda"
        style={{ '--cal-col': activeIndex % 7 } as React.CSSProperties}
      >
        {renderDayPanel(true)}
      </section>
    ))
  }

  return (
    <section id="monthly-calendar" className={`club-calendar-section ${compact ? 'club-calendar-section-compact' : ''} scroll-mt-24 bg-[var(--app-surface-soft)] px-5 py-12 sm:py-16`}>
      <div className="mx-auto max-w-7xl">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            {compact && <p className="apple-eyebrow">Monthly calendar</p>}
            <Heading className="apple-display mt-3 text-4xl sm:text-5xl">동아리 일정 캘린더</Heading>
            <p className="apple-copy mt-4 max-w-2xl text-lg">
              공지사항 목록만으로 놓치기 쉬운 정기 회의, 세미나, 스터디, 발표, 모집 마감, MT/행사를 월별 흐름으로 확인합니다.
            </p>
          </div>
        </div>
        <div className="club-calendar-toolbar mt-6">
          <div className="club-calendar-nav" role="group" aria-label="달 이동">
            <button type="button" onClick={() => goToMonth(-1)} aria-label="이전 달"><ChevronLeft size={18} aria-hidden="true" /></button>
            <MonthHeading className="club-calendar-title" aria-live="polite">{calendarMonth.title}</MonthHeading>
            <button type="button" onClick={() => goToMonth(1)} aria-label="다음 달"><ChevronRight size={18} aria-hidden="true" /></button>
            <button type="button" className="club-calendar-today-button" onClick={goToToday}>오늘</button>
          </div>
        <div className="club-calendar-controls" aria-label="달력 년도와 월 선택">
          <label>
            <span>년도</span>
            <input
              type="number"
              min={CALENDAR_MIN_YEAR}
              max={CALENDAR_MAX_YEAR}
              step="1"
              value={yearDraft ?? selectedYear}
              onChange={(event) => updateSelectedYear(event.target.value)}
              onBlur={() => setYearDraft(null)}
              aria-label="년도 선택"
            />
          </label>
          <label>
            <span>월</span>
            <select
              value={selectedMonth}
              onChange={(event) => {
                clearDayMessages()
                setSelectedDay(null)
                setSelectedMonth(Number(event.target.value))
              }}
              aria-label="월 선택"
            >
              {calendarMonthOptions.map((month) => (
                <option key={month.value} value={month.value}>{month.label}</option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={exportCalendarIcs}
            aria-label="캘린더 내보내기 (.ics)"
            disabled={isLocked || !hasAnyEvent}
            className="apple-action-secondary inline-flex min-h-10 items-center justify-center gap-2 px-4 text-sm disabled:opacity-50"
          >
            <Download size={15} aria-hidden="true" />
            <span className="cal-export-long" aria-hidden="true">캘린더 내보내기 (.ics)</span>
            <span className="cal-export-short" aria-hidden="true">내보내기</span>
          </button>
        </div>
        </div>

        {user && (
          <div className="calendar-external-bar" role="group" aria-label="외부 대회">
            <button
              type="button"
              onClick={toggleExternal}
              aria-pressed={showExternal}
              data-testid="calendar-external-toggle"
              title="Codeforces·CTFtime의 예정 대회를 달력에 겹쳐 보여줍니다"
              className={`calendar-external-chip ${showExternal ? 'is-on' : ''}`}
            >
              <Trophy size={14} aria-hidden="true" />
              외부 대회
              {showExternal && contestsQuery.isSuccess && <span className="calendar-external-chip-count">{externalContests.length}</span>}
            </button>
          {showExternal && (
            <label>
              <span>대회 분야</span>
              <select value={externalCategory} onChange={(event) => changeExternalCategory(event.target.value)} aria-label="외부 대회 분야" data-testid="calendar-external-category">
                <option value="ALL">전체</option>
                <option value="ALGORITHM">알고리즘</option>
                <option value="CTF">CTF</option>
              </select>
            </label>
          )}
          </div>
        )}
        {user && showExternal && contestsQuery.isError && (
          <p role="status" className="mt-2 text-sm text-[var(--app-muted)]">외부 대회 일정을 불러오지 못했습니다. 동아리 일정은 그대로 볼 수 있어요.</p>
        )}

        <CalendarSubscribePanel loggedIn={Boolean(user)} />

        <div className="cal-layout mt-4">
          <div className="cal-board">
            <div className="cal-weekdays" aria-hidden="true">
              {calendarWeekdays.map((weekday) => (
                <span key={weekday}>{weekday}</span>
              ))}
            </div>
            <div className="cal-grid" onKeyDown={moveBetweenDays}>
              {gridCells}
            </div>
          </div>

          {!compact && !isLocked && !phone && (
            <div className="cal-panel-slot">
              <aside className="cal-panel" aria-label="선택한 날짜의 일정" data-testid="calendar-agenda">
                {renderDayPanel(false)}
              </aside>
            </div>
          )}
        </div>

        {compact && !isLocked && (
          <div aria-live="polite" className="cal-inline-live">
            {selectedDay !== null && (
              <section key={dayKey} className="cal-inline" aria-label="선택한 날짜의 일정" data-testid="calendar-inline-day">
                <header className="cal-panel-head">
                  <span className="cal-panel-day">{activeDay}</span>
                  <span className="cal-panel-meta">
                    {selectedMonth + 1}월 {WEEKDAY_LONG[activeDate.getDay()]}{activeDayEvents.length > 0 ? ` · 일정 ${activeDayEvents.length}개` : ''}
                  </span>
                  <button
                    type="button"
                    className="cal-inline-close"
                    onClick={(event) => {
                      setSelectedDay(null)
                      event.currentTarget.closest('.club-calendar-section')?.querySelector<HTMLElement>(`.cal-grid [data-day="${activeDay}"]`)?.focus()
                    }}
                  >
                    닫기
                  </button>
                </header>
                {activeDayEvents.length > 0 ? (
                  <ul className="cal-rows">{activeDayEvents.map((event) => renderAgendaRow(event))}</ul>
                ) : (
                  <div className="cal-panel-empty"><p>{loading ? '일정을 불러오는 중입니다.' : error || '이날은 일정이 없어요'}</p></div>
                )}
                <Link to="/monthly-calendar" className="cal-inline-link">달력에서 크게 보기</Link>
              </section>
            )}
          </div>
        )}

        {/* Below the calendar: above it, the two forms pushed the month under the fold for every officer visit. */}
        {isAdmin && !isLocked && (
          <div ref={composerRef} className="mt-4">
            <CalendarScheduleComposer
              key={editingDateSchedule ? `date-edit-${editingDateSchedule.id}` : 'calendar-composer'}
              onDateCreated={handleDateCreated}
              onDateUpdated={handleDateUpdated}
              editingDateSchedule={editingDateSchedule}
              onDateEditDone={() => setEditingDateSchedule(null)}
            />
          </div>
        )}

        <div className="club-calendar-shell-status mt-4">
          {(authLoading || loading) && (
            <div className="calendar-empty-state">
              동아리 일정을 불러오는 중입니다.
            </div>
          )}
          {isLocked && (
            <div className="calendar-empty-state">
              <strong>회원 전용 일정</strong>
              <span>회원 로그인 후 월별 동아리 일정을 확인할 수 있습니다.</span>
              <button type="button" onClick={() => navigate('/login')} className="apple-action-primary ml-2 inline-flex min-h-9 items-center justify-center px-3 py-1.5 text-xs">
                로그인
              </button>
            </div>
          )}
          {!isLocked && !loading && error && (
            <div className="calendar-empty-state">
              {error}
            </div>
          )}
          {compact && !isLocked && !loading && !error && !hasAnyEvent && (
            <div className="calendar-empty-state">
              등록된 일정이 없습니다. 실제 정기 회의, 세미나, 스터디, 프로젝트 발표, 모집 마감, MT/행사 일정이 추가되면 캘린더에 표시됩니다.
            </div>
          )}
        </div>
      </div>
    </section>
  )
}

export default ClubCalendarSection
