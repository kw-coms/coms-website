import PageHeading from '../../components/PageHeading'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Download, GraduationCap, List, Plus, Trophy } from 'lucide-react'
import {
  CALENDAR_MAX_YEAR,
  CALENDAR_MIN_YEAR,
  WEEKDAY_LONG,
  WEEKDAY_SHORT,
  cellEvents,
  parseCalendarYear,
} from '../../utils/monthlyCalendar'
import { buildIcsCalendar } from '../../utils/icsExport'
import { showToast } from '../../components/common/Toast'
import { calendarWeekdays, calendarMonthOptions } from '../../data/homeContent'
import { parseLocalDate, useClubActivities } from '../../shared/homeUi'
import { CalendarScheduleComposer } from './CalendarScheduleComposer'
import { CalendarSubscribePanel } from './CalendarSubscribePanel'
import { CalendarListView } from './CalendarListView'
import { DayRows } from './CalendarRows'
import { LoadFailure } from './LoadFailure'
import { useCalendarMonth } from './useCalendarMonth'
import { useScheduleActions } from './useScheduleActions'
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

const VIEW_KEY = 'coms:calendar:view'
const SCHOOL_KEY = 'coms:calendar:school-events'
const EXTERNAL_PREF_KEY = 'coms:calendar:external-contests'
const EXTERNAL_CATEGORY_KEY = 'coms:calendar:external-category'
const readStored = (key: string) => {
  try { return localStorage.getItem(key) } catch { return null }
}
const store = (key: string, value: string) => {
  try { localStorage.setItem(key, value) } catch { /* private mode: the choice just lasts this visit */ }
}
// Phones start on the list, wider screens on the month grid. Read once, so turning a tablet keeps the view.
const initialView = () => {
  const stored = readStored(VIEW_KEY)
  if (stored === 'list' || stored === 'grid') return stored
  return window.matchMedia(PHONE_QUERY).matches ? 'list' : 'grid'
}

function ClubCalendarSection({ compact = false }: { compact?: boolean }) {
  const navigate = useNavigate()
  const phone = usePhone()
  const { user, authLoading, records, loading, loadError, prependActivity, mergeActivity, removeActivity, retry } = useClubActivities('일정을 불러오지 못했습니다.')
  const { permissions } = usePermissions()
  // Opens on the club's (Seoul) month, whatever the browser's time zone.
  const [initialYear, initialMonth] = seoulMinute().split('-').map(Number)
  const error = loadError
  const [selectedYear, setSelectedYear] = useState(initialYear)
  // What is typed in the year box while it is not a usable year yet; null shows selectedYear.
  const [yearDraft, setYearDraft] = useState<string | null>(null)
  const [selectedMonth, setSelectedMonth] = useState(initialMonth - 1)
  const [selectedDay, setSelectedDay] = useState(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [composing, setComposing] = useState(false)
  // 오늘 starts the list over even when it is already on this month.
  const [listNonce, setListNonce] = useState(0)

  const [storedView, setView] = useState(initialView)
  const view = compact ? 'grid' : storedView
  const [showSchool, setShowSchool] = useState(() => readStored(SCHOOL_KEY) !== 'off')
  // Off unless the member has turned them on.
  const [showExternal, setShowExternal] = useState(() => readStored(EXTERNAL_PREF_KEY) === 'on')
  const [externalCategory, setExternalCategory] = useState(() => {
    const value = readStored(EXTERNAL_CATEGORY_KEY)
    return value === 'ALGORITHM' || value === 'CTF' ? value : 'ALL'
  })
  const toggleSchool = () => {
    setShowSchool(!showSchool)
    store(SCHOOL_KEY, showSchool ? 'off' : 'on')
  }
  const toggleExternal = () => {
    setShowExternal(!showExternal)
    store(EXTERNAL_PREF_KEY, showExternal ? 'off' : 'on')
  }
  const changeExternalCategory = (value: string) => {
    setExternalCategory(value)
    store(EXTERNAL_CATEGORY_KEY, value)
  }

  const scheduleItems = (user ? records || [] : []).filter((item) => item.kind === 'SCHEDULE' && item.eventDate)
  const sources = { member: Boolean(user), scheduleItems, showSchool, showExternal, category: externalCategory }
  const { calendarMonth, eventsByDay, contestCount, contests: contestsQuery, schoolFailed, retrySchool } = useCalendarMonth(selectedYear, selectedMonth, { ...sources, countContests: true })
  const actions = useScheduleActions({ scheduleItems, removeActivity })
  const { composerRef, editingDateSchedule, setEditingDateSchedule, calendarNotice, calendarActionError, clearDayMessages } = actions
  const hasAnyEvent = Object.values(eventsByDay).some((list: any) => list.some((event) => !event.external))
  const isLocked = !authLoading && !user
  const isAdmin = canManageContent(permissions)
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
  const nextGroup = groupsWhere((day) => day > activeDay)
    .map((group) => ({ ...group, events: group.events.filter((event) => !event.external) }))
    .find((group) => group.events.length > 0)
  const dayKey = `${selectedYear}-${selectedMonth}-${activeDay}`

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
    if (view === 'list') {
      setListNonce((nonce) => nonce + 1)
      window.scrollTo({ top: 0 })
    }
  }

  // Switching keeps the date: the grid's picked day becomes the list's first, and the day being read
  // in the list becomes the grid's picked one.
  const switchView = () => {
    const next = view === 'list' ? 'grid' : 'list'
    if (next === 'grid') {
      const read = window.scrollY > 0
        ? [...document.querySelectorAll<HTMLElement>('.cal-list-day')].find((node) => node.getBoundingClientRect().bottom > 120)
        : undefined
      const date = parseLocalDate(read?.dataset.date)
      if (date) {
        setSelectedYear(date.getFullYear())
        setSelectedMonth(date.getMonth())
        setSelectedDay(date.getDate())
      }
    } else {
      setSelectedDay(activeDay)
    }
    clearDayMessages()
    setEditingDateSchedule(null)
    setComposing(false)
    setView(next)
    store(VIEW_KEY, next)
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

  const showDate = (value) => {
    const date = parseLocalDate(value)
    // The list stays where the officer is reading; the grid moves to the schedule just saved.
    if (!date || view === 'list') return
    setYearDraft(null)
    setSelectedYear(date.getFullYear())
    setSelectedMonth(date.getMonth())
    setSelectedDay(date.getDate())
  }

  const handleDateCreated = (created) => {
    prependActivity(created)
    showDate(created.eventDate)
  }

  const handleDateUpdated = (updated) => {
    mergeActivity(updated)
    setEditingDateSchedule(null)
    showDate(updated.eventDate)
  }

  // The grid prints these in its day panel; the list has no one place, so they are toasts there.
  useEffect(() => {
    if (view !== 'list') return
    if (calendarActionError) showToast({ message: calendarActionError, tone: 'error' })
    else if (calendarNotice) showToast({ message: calendarNotice, tone: 'success' })
  }, [view, calendarNotice, calendarActionError])

  const exportCalendarIcs = () => {
    // Flatten the visible month, dropping canceled occurrences and the
    // duplicated middle/end segments of multi-day ranges (kept only on the
    // showTitle day) so each event becomes a single VEVENT.
    const events = Object.values(eventsByDay)
      .flatMap((dayEvents) => (Array.isArray(dayEvents) ? dayEvents : []))
      .filter((event: any) => !event.external && !event.canceled && !(event.range && !event.showTitle))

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

  const rowOptions = isAdmin ? { actions } : {}
  const listedCount = activeDayEvents.filter((event) => !event.external).length

  const renderDayPanel = (expanded: boolean) => {
    return (
      <div className="cal-panel-body" key={dayKey}>
        <header className="cal-panel-head">
          <span className="cal-panel-day">{activeDay}</span>
          <span className="cal-panel-meta">
            {WEEKDAY_LONG[activeDate.getDay()]}{listedCount > 0 ? ` · 일정 ${listedCount}개` : ''}
          </span>
        </header>
        <div className="cal-panel-scroll" tabIndex={expanded ? undefined : 0} role={expanded ? undefined : 'group'} aria-label={expanded ? undefined : '선택한 날의 일정과 이번 달 남은 일정'}>
        <div className="cal-panel-days">
          {activeDayEvents.length > 0 ? (
            <DayRows events={activeDayEvents} {...rowOptions} />
          ) : loading ? (
            <div className="cal-panel-empty"><p>일정을 불러오는 중입니다.</p></div>
          ) : error ? (
            <LoadFailure what="일정을" onRetry={retry} />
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
                <DayRows events={group.events} />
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
      const { visible, overflowCount, count, contestCount, showContests } = cellEvents(dayEvents)
      const column = (calendarMonth.leadingBlanks + day - 1) % 7
      const isSelected = !isLocked && (compact ? selectedDay === day : activeDay === day)
      return (
        <div key={day} className={`cal-day ${count ? 'cal-day-active' : ''} ${count > 2 ? 'cal-day-many' : ''} ${isSelected ? 'cal-day-selected' : ''} ${todayDay === day ? 'cal-day-today' : ''} ${column >= 5 ? 'cal-day-weekend' : ''}`}>
          <button
            type="button"
            className="cal-day-number"
            onClick={() => (compact ? (isLocked ? navigate('/monthly-calendar') : setSelectedDay(selectedDay === day ? null : day)) : isLocked ? undefined : selectCalendarDay(day))}
            aria-label={`${day}일 일정 보기`}
            aria-describedby={count > 0 || contestCount > 0 ? `cal-day-count-${day}` : undefined}
            aria-pressed={isSelected}
            aria-current={todayDay === day ? 'date' : undefined}
            data-day={day}
          >
            {day}
          </button>
          {(count > 0 || contestCount > 0) && (
            <span id={`cal-day-count-${day}`} className="sr-only">
              {[count > 0 && `일정 ${count}개`, contestCount > 0 && `대회 ${contestCount}건`].filter(Boolean).join(', ')}
            </span>
          )}
          <div className="cal-events" aria-hidden="true">
            {visible.map((event: any) => {
              const school = event.sourceType === 'school'
              // A long school event is a label on its first and last day, not a band.
              const band = event.range && event.cellTitle === undefined
              return (
                <span
                  key={event.id}
                  className={`cal-event ${school ? 'cal-event-school' : ''} ${band ? `cal-event-range cal-event-range-${event.segment}` : ''} ${band && column === 0 && event.segment !== 'start' ? 'cal-event-wrap' : ''} ${band && (event.showTitle || column === 0) ? 'cal-event-labeled' : ''} ${event.recurring ? 'cal-event-recurring' : ''} ${event.canceled ? 'cal-event-canceled' : ''}`}
                  style={event.colorHex ? { '--calendar-event-color': event.colorHex } as React.CSSProperties : undefined}
                >
                  {event.cellTitle ?? (event.showTitle || (band && column === 0) ? event.title : '')}
                </span>
              )
            })}
            {overflowCount > 0 && !compact && <span className="cal-day-more">+{overflowCount}</span>}
            {showContests && <span className="cal-day-contests">대회 {contestCount}</span>}
          </div>
          {count > 2 && <span className="cal-day-count" aria-hidden="true">{count}</span>}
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

  const composer = (
    <CalendarScheduleComposer
      key={editingDateSchedule ? `date-edit-${editingDateSchedule.id}` : 'calendar-composer'}
      onDateCreated={handleDateCreated}
      onDateUpdated={handleDateUpdated}
      editingDateSchedule={editingDateSchedule}
      onDateEditDone={() => setEditingDateSchedule(null)}
    />
  )
  const inList = view === 'list' && !isLocked
  const subscribe = (
    <CalendarSubscribePanel loggedIn={Boolean(user)}>
      <button type="button" onClick={exportCalendarIcs} disabled={isLocked || !hasAnyEvent} className="apple-action-secondary inline-flex min-h-11 items-center gap-2 px-4 text-sm disabled:opacity-50">
        <Download size={15} aria-hidden="true" />
        캘린더 내보내기 (.ics)
      </button>
    </CalendarSubscribePanel>
  )

  return (
    <section id="monthly-calendar" className={`club-calendar-section ${compact ? 'club-calendar-section-compact bg-[var(--app-surface-soft)] px-4 py-10 sm:px-5 sm:py-16' : 'page-section'} ${inList ? 'club-calendar-section-list' : ''} scroll-mt-24`}>
      <div className={compact ? 'mx-auto max-w-7xl' : 'page-column'}>
        {/* On its own page the title is the tab's name and the page's <h1>; the home page has its own, and says whose calendar this is. */}
        {compact ? (
          <div className="cal-head">
            <div>
              <p className="apple-eyebrow">Monthly calendar</p>
              <h2 className="apple-display cal-title">동아리 일정</h2>
            </div>
            {subscribe}
          </div>
        ) : <PageHeading action={subscribe}>월별 일정</PageHeading>}
        <div className="club-calendar-toolbar">
          <div className="club-calendar-nav" role="group" aria-label="달 이동">
            <button type="button" onClick={() => goToMonth(-1)} aria-label="이전 달"><ChevronLeft size={18} aria-hidden="true" /></button>
            <MonthHeading className="club-calendar-title" aria-live="polite">
              <button type="button" className="cal-month-button" aria-expanded={pickerOpen} title="연도와 달 고르기" onClick={() => setPickerOpen(!pickerOpen)}>
                {calendarMonth.title}
                <ChevronDown size={16} aria-hidden="true" />
              </button>
            </MonthHeading>
            <button type="button" onClick={() => goToMonth(1)} aria-label="다음 달"><ChevronRight size={18} aria-hidden="true" /></button>
            <button type="button" className="club-calendar-today-button" onClick={goToToday}>오늘</button>
          </div>
          <div className="cal-filters">
            {!compact && !isLocked && (
              <button type="button" className="cal-chip-button cal-view-toggle" aria-label={view === 'list' ? '달력 보기' : '목록 보기'} onClick={switchView}>
                {view === 'list' ? <CalendarDays size={15} aria-hidden="true" /> : <List size={15} aria-hidden="true" />}
                {view === 'list' ? '달력' : '목록'}
              </button>
            )}
            {user && (
              <>
                <button type="button" onClick={toggleSchool} aria-pressed={showSchool} data-testid="calendar-school-toggle" title="광운대 학사일정" className={`cal-chip-button ${showSchool ? 'is-on' : ''}`}>
                  <GraduationCap size={15} aria-hidden="true" />
                  학교
                </button>
                <div className="calendar-external-bar" role="group" aria-label="외부 대회">
                  <button type="button" onClick={toggleExternal} aria-pressed={showExternal} data-testid="calendar-external-toggle" title="Codeforces·CTFtime의 예정 대회" className={`cal-chip-button ${showExternal ? 'is-on' : ''}`}>
                    <Trophy size={14} aria-hidden="true" />
                    대회
                    {contestsQuery.isSuccess && <span className="calendar-external-chip-count">{contestCount}</span>}
                  </button>
                  {showExternal && (
                    <select className="cal-chip-button" value={externalCategory} onChange={(event) => changeExternalCategory(event.target.value)} aria-label="외부 대회 분야" data-testid="calendar-external-category">
                      <option value="ALL">전체</option>
                      <option value="ALGORITHM">알고리즘</option>
                      <option value="CTF">CTF</option>
                    </select>
                  )}
                </div>
              </>
            )}
          </div>
          {pickerOpen && (
            <div className="club-calendar-controls" role="group" aria-label="달력 년도와 월 선택">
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
            </div>
          )}
        </div>

        {view === 'grid' && user && showSchool && schoolFailed && (
          <LoadFailure what="학교 일정을" onRetry={() => retrySchool()} />
        )}
        {view === 'grid' && user && showExternal && contestsQuery.isError && (
          <LoadFailure what="외부 대회를" onRetry={() => contestsQuery.refetch()} />
        )}

        {inList && isAdmin && (
          <button type="button" className="cal-chip-button mt-2" aria-expanded={composing} onClick={() => setComposing(!composing)}>
            <Plus size={15} aria-hidden="true" />
            일정 추가
          </button>
        )}
        {inList && isAdmin && composing && !editingDateSchedule && <div>{composer}</div>}

        {inList && (
          <CalendarListView
            key={`${selectedYear}-${selectedMonth}-${activeDay}-${listNonce}`}
            anchor={{ year: selectedYear, month: selectedMonth, day: activeDay }}
            sources={sources}
            loading={authLoading || loading}
            error={error}
            onRetry={retry}
            rows={isAdmin ? { actions, collapsed: true, composer: <div ref={composerRef}>{composer}</div> } : {}}
          />
        )}

        {view === 'grid' && (
          <div className="cal-layout mt-3">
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
        )}

        {compact && !isLocked && (
          <div aria-live="polite" className="cal-inline-live">
            {selectedDay !== null && (
              <section key={dayKey} className="cal-inline" aria-label="선택한 날짜의 일정" data-testid="calendar-inline-day">
                <header className="cal-panel-head">
                  <span className="cal-panel-day">{activeDay}</span>
                  <span className="cal-panel-meta">
                    {selectedMonth + 1}월 {WEEKDAY_LONG[activeDate.getDay()]}{listedCount > 0 ? ` · 일정 ${listedCount}개` : ''}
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
                  <DayRows events={activeDayEvents} />
                ) : (
                  error && !loading
                    ? <LoadFailure what="일정을" onRetry={retry} />
                    : <div className="cal-panel-empty"><p>{loading ? '일정을 불러오는 중입니다.' : '이날은 일정이 없어요'}</p></div>
                )}
                <Link to="/monthly-calendar" className="cal-inline-link">달력에서 크게 보기</Link>
              </section>
            )}
          </div>
        )}

        {/* Below the calendar: above it, the two forms pushed the month under the fold for every officer visit. */}
        {view === 'grid' && isAdmin && !isLocked && <div ref={composerRef}>{composer}</div>}

        {(view === 'grid' || isLocked) && (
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
            {compact && !isLocked && !loading && error && selectedDay === null && <LoadFailure what="일정을" onRetry={retry} />}
            {compact && !isLocked && !loading && !error && !hasAnyEvent && (
              <div className="calendar-empty-state">
                등록된 일정이 없습니다.
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  )
}

export default ClubCalendarSection
