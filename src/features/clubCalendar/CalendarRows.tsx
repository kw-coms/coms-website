import { useState, type CSSProperties, type ReactNode } from 'react'
import { ChevronDown, ExternalLink } from 'lucide-react'
import { safeContestHref } from '../../utils/contestLinks'
import { WEEKDAY_SHORT, isExternalOngoing, parseLocalDate } from '../../utils/monthlyCalendar'
import { formatActivityDate } from '../../shared/homeUi'
import { isSafeUrl } from '../../utils/sanitizeHtml'
import { seoulMinute } from '../../utils/bookingTime'
import type { ScheduleActions } from './useScheduleActions'

export interface RowOptions {
  /** Officers only: without it a row offers no edit controls. */
  actions?: ScheduleActions
  /** The list keeps each row's controls behind one button, so a month is not a wall of them. */
  collapsed?: boolean
  /** The edit form, drawn under the row being edited (list view). */
  composer?: ReactNode
}

// "12월 18일 ~ 20일", or '' for a single day.
function periodLabel(event) {
  const first = parseLocalDate(event.startDate)
  const last = parseLocalDate(event.endDate)
  if (!event.range || !first || !last || event.startDate === event.endDate) return ''
  return `${first.getMonth() + 1}월 ${first.getDate()}일 ~ ${first.getMonth() === last.getMonth() ? '' : `${last.getMonth() + 1}월 `}${last.getDate()}일`
}

// One quiet line under a row's title, from what the event actually has.
function subtitle(event) {
  if (event.external) {
    const when = event.range && event.startDate !== event.endDate
      ? `${formatActivityDate(event.startDate)} ~ ${formatActivityDate(event.endDate)}`
      : ''
    return ['외부 대회', event.sourceLabel, `${event.duration} 진행`, when].filter(Boolean).join(' · ')
  }
  const weekly = event.recurring ? `매주 ${WEEKDAY_SHORT[parseLocalDate(event.date)?.getDay() ?? 0]}` : ''
  return [event.location, event.categoryName, weekly, periodLabel(event), event.canceled ? '취소됨' : ''].filter(Boolean).join(' · ')
}

// "진행 중" follows Seoul time, not the browser's.
function isOngoing(event) {
  if (event.canceled) return false
  const [today, now] = seoulMinute().split('T')
  if (event.external) return event.date <= today && isExternalOngoing(event, Date.parse(`${today}T${now}:00+09:00`))
  return event.date === today && Boolean(event.startTime && event.endTime) && event.startTime <= now && now < event.endTime
}

function RowTime({ event }) {
  if (event.external) {
    return (
      <>
        <strong>{event.startTime}</strong>
        <span>KST</span>
      </>
    )
  }
  if (event.sourceType === 'school') return <span className="cal-row-school-mark">학교</span>
  if (!event.startTime) return <strong>종일</strong>
  const deadline = !event.endTime && event.startTime >= '23:00'
  return (
    <>
      <strong>{event.startTime}</strong>
      {event.endTime ? <span>{event.endTime}</span> : deadline ? <span>마감</span> : null}
    </>
  )
}

function CalendarRow({ event, actions, collapsed = false, composer }: { event: any } & RowOptions) {
  const [open, setOpen] = useState(false)
  const editable = actions && !event.external && event.sourceType !== 'school'
  const editing = editable && composer && actions.editingDateSchedule?.id === event.activityId && !event.recurring
  const exceptionOpen = editable && actions.exceptionEditor?.eventId === event.id
  const sub = subtitle(event)
  const schoolHref = event.sourceType === 'school' && event.url && isSafeUrl(event.url) ? event.url : ''
  return (
    <li
      className={`cal-row ${event.external ? 'cal-row-external' : ''} ${event.sourceType === 'school' ? 'cal-row-school' : ''} ${event.canceled ? 'cal-row-canceled' : ''}`}
      style={event.colorHex ? { '--calendar-event-color': event.colorHex } as CSSProperties : undefined}
    >
      <div className="cal-row-time"><RowTime event={event} /></div>
      <div className="cal-row-body">
        <p className="cal-row-title">
          {schoolHref
            ? <a href={schoolHref} target="_blank" rel="noopener noreferrer" title="학교 학사일정 (새 탭)"><strong>{event.title}</strong></a>
            : <strong>{event.title}</strong>}
          {isOngoing(event) && <span className="cal-row-now">진행 중</span>}
        </p>
        {sub && <p className="cal-row-sub">{sub}</p>}
        {event.description && <p className="cal-row-desc">{event.description}</p>}
        {event.external && safeContestHref(event.url) && (
          <a href={safeContestHref(event.url) ?? undefined} target="_blank" rel="noopener noreferrer" className="calendar-external-link">
            <ExternalLink size={13} aria-hidden="true" />
            대회 페이지 열기 (새 탭)
          </a>
        )}
        {editable && collapsed && (
          <button type="button" className="cal-row-manage" aria-expanded={open} aria-label={`${event.title} 관리`} onClick={() => setOpen(!open)}>
            관리
          </button>
        )}
        {editable && (!collapsed || open) && !event.recurring && (
          <div className="cal-row-actions">
            <button type="button" onClick={() => actions.startDateEdit(event)}>날짜 일정 수정 시작</button>
            <button type="button" className="is-danger" onClick={() => actions.deleteDateSchedule(event)}>날짜 일정 삭제</button>
          </div>
        )}
        {editable && (!collapsed || open) && event.recurring && (
          <div className="cal-row-actions">
            {!event.canceled && (
              <button type="button" onClick={() => actions.cancelRecurringOccurrence(event)} disabled={actions.exceptionSaving}>이번 일정 취소</button>
            )}
            <button type="button" onClick={() => actions.startExceptionEdit(event)} disabled={actions.exceptionSaving}>시간 변경</button>
            {(event.exceptionId || event.canceled) && (
              <button type="button" className="is-danger" onClick={() => actions.clearRecurringException(event)} disabled={actions.exceptionSaving}>예외 해제</button>
            )}
          </div>
        )}
        {exceptionOpen && (
          <div className="calendar-exception-editor">
            <label>
              <span>예외 시작 시간</span>
              <input
                type="time"
                value={actions.exceptionEditor.startTime}
                onChange={(changeEvent) => actions.setExceptionEditor((prev) => ({ ...prev, startTime: changeEvent.target.value }))}
              />
            </label>
            <label>
              <span>예외 종료 시간</span>
              <input
                type="time"
                value={actions.exceptionEditor.endTime}
                onChange={(changeEvent) => actions.setExceptionEditor((prev) => ({ ...prev, endTime: changeEvent.target.value }))}
              />
            </label>
            <button type="button" onClick={() => actions.saveExceptionEdit(event)} disabled={actions.exceptionSaving}>
              시간 변경 저장
            </button>
          </div>
        )}
      </div>
      {editing && <div className="cal-row-composer">{composer}</div>}
    </li>
  )
}

/** A day's rows in the fixed order, the outside contests folded into one "대회 N건" line at the end. */
export function DayRows({ events, ...options }: { events: any[] } & RowOptions) {
  const [open, setOpen] = useState(false)
  const rows = events.filter((event) => !event.external)
  const contests = events.filter((event) => event.external)
  return (
    <>
      {rows.length > 0 && <ul className="cal-rows">{rows.map((event) => <CalendarRow key={event.id} event={event} {...options} />)}</ul>}
      {contests.length > 0 && (
        <div className="cal-contests">
          <button type="button" className="cal-contests-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
            대회 {contests.length}건
            <ChevronDown size={14} aria-hidden="true" />
          </button>
          {open && <ul className="cal-rows">{contests.map((event) => <CalendarRow key={event.id} event={event} />)}</ul>}
        </div>
      )}
    </>
  )
}
