import { addDays, minutesBetween, seoulMinute, seoulToday } from './bookingTime'

// What the recruit settings mean right now. The admin picks a mode; every badge, hero line and
// apply button reads it from here instead of guessing from the free-text status line.
// PERIOD start/end are Seoul date-times without a zone ("2026-12-20T09:00"), compared as text in Seoul time.

export type RecruitMode = 'ALWAYS_OPEN' | 'PERIOD' | 'CLOSED'

export type RecruitSettingsLike = {
  recruitMode?: RecruitMode
  recruitStartAt?: string | null
  recruitEndAt?: string | null
  recruitmentStatus: string
}

export type RecruitState = {
  // 'legacy' = the server sent no mode (an old payload): fall back to the status text.
  phase: 'always' | 'open' | 'upcoming' | 'ended' | 'closed' | 'legacy'
  /** Short text for badges and the hero: "상시 모집 중", "모집 중 · D-3", "모집 예정 (12월 20일 시작)", "모집 마감". */
  label: string
  /** The apply form and apply buttons are on. */
  canApply: boolean
  /** The recruit-alert sign-up is offered (the next recruiting has not started). */
  offerAlert: boolean
}

const minute = (value: string) => value.slice(0, 16)

export function recruitState(settings: RecruitSettingsLike, now = new Date()): RecruitState {
  const mode = settings.recruitMode
  if (!mode) {
    const status = settings.recruitmentStatus
    const open = /모집\s*중|상시/.test(status) && !/마감|종료/.test(status)
    return { phase: 'legacy', label: status, canApply: true, offerAlert: !open && /마감|종료/.test(status) }
  }
  if (mode === 'ALWAYS_OPEN') return { phase: 'always', label: '상시 모집 중', canApply: true, offerAlert: false }
  if (mode === 'CLOSED') return { phase: 'closed', label: '모집 마감', canApply: false, offerAlert: true }
  const start = settings.recruitStartAt ? minute(settings.recruitStartAt) : ''
  const end = settings.recruitEndAt ? minute(settings.recruitEndAt) : ''
  if (!start || !end) return { phase: 'closed', label: '모집 마감', canApply: false, offerAlert: true }
  const current = seoulMinute(now)
  if (current < start) {
    const [, month, day] = start.slice(0, 10).split('-').map(Number)
    return { phase: 'upcoming', label: `모집 예정 (${month}월 ${day}일 시작)`, canApply: false, offerAlert: true }
  }
  if (current >= end) return { phase: 'ended', label: '모집 마감', canApply: false, offerAlert: true }
  const left = minutesBetween(seoulToday(now), addDays(end.slice(0, 10), 0)) / 1440
  return { phase: 'open', label: left <= 0 ? '모집 중 · 오늘 마감' : `모집 중 · D-${left}`, canApply: true, offerAlert: false }
}
