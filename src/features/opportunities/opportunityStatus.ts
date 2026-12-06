import type { Opportunity, OpportunityDates, OpportunityMode, OpportunityRegion } from '../../services/opportunityApi'

export type OpportunityPhase = 'upcoming' | 'ongoing' | 'ended' | 'unknown'

// Published dates are Seoul-local values. A date-only deadline includes its entire day.
export function opportunityTime(value: string | null, end = false): number | null {
  if (!value) return null
  const local = value.length === 10 ? `${value}T${end ? '23:59:59.999' : '00:00:00'}` : value
  const instant = Date.parse(`${local}+09:00`)
  return Number.isFinite(instant) ? instant : null
}

export function periodPhase(start: string | null, end: string | null, now: number): OpportunityPhase {
  const from = opportunityTime(start)
  const until = opportunityTime(end, true)
  if (from !== null && now < from) return 'upcoming'
  if (until !== null && now > until) return 'ended'
  if (from !== null || until !== null) return 'ongoing'
  return 'unknown'
}

export function opportunityPhases(dates: OpportunityDates, now: number) {
  const application = periodPhase(dates.applicationStart, dates.applicationEnd, now)
  const event = periodPhase(dates.eventStart, dates.eventEnd, now)
  return { application, event, overall: event !== 'unknown' ? event : application }
}

const phaseOrder: Record<OpportunityPhase, number> = { ongoing: 0, upcoming: 1, ended: 2, unknown: 3 }
const comparePublication = (a: Opportunity, b: Opportunity) =>
  (Date.parse(b.publishedAt ?? '') || 0) - (Date.parse(a.publishedAt ?? '') || 0) || a.id - b.id

export function deadlineWithinWeek(dates: OpportunityDates, now: number): boolean {
  const end = opportunityTime(dates.applicationEnd, true)
  const start = opportunityTime(dates.applicationStart)
  return end !== null && end >= now && end <= now + 7 * 24 * 60 * 60 * 1000
    && (!dates.applicationStart || (start !== null && start <= now))
}

export function compareOpportunitiesDeadline(a: Opportunity, b: Opportunity, now: number): number {
  const left = opportunityTime(a.applicationEnd, true)
  const right = opportunityTime(b.applicationEnd, true)
  const group = (time: number | null) => time === null ? 2 : time < now ? 1 : 0
  const leftGroup = group(left)
  const rightGroup = group(right)
  if (leftGroup !== rightGroup) return leftGroup - rightGroup
  if (left !== null && right !== null && left !== right) return leftGroup === 1 ? right - left : left - right
  return comparePublication(a, b)
}

export function compareOpportunitiesSoon(a: Opportunity, b: Opportunity, now: number): number {
  const first = opportunityPhases(a, now).overall
  const second = opportunityPhases(b, now).overall
  if (first !== second) return phaseOrder[first] - phaseOrder[second]
  const dateFor = (item: Opportunity, phase: OpportunityPhase) => {
    const start = item.eventStart ?? item.applicationStart
    const end = item.eventEnd ?? item.applicationEnd
    return phase === 'upcoming' ? opportunityTime(start) ?? opportunityTime(end, true)
      : opportunityTime(end, true) ?? opportunityTime(start)
  }
  const left = dateFor(a, first)
  const right = dateFor(b, second)
  if (left !== null && right !== null && left !== right) return first === 'ended' ? right - left : left - right
  if (left !== null && right === null) return -1
  if (left === null && right !== null) return 1
  return comparePublication(a, b)
}

const dayNumber = (value: string) => Date.parse(value.slice(0, 10) + 'T00:00:00Z') / 86_400_000
const seoulDay = (now: number) => Math.floor((now + 9 * 3_600_000) / 86_400_000)

export function sharesEventDate(left: OpportunityDates, right: OpportunityDates): boolean {
  if (!left.eventStart || !right.eventStart) return false
  const leftStart = dayNumber(left.eventStart)
  const leftEnd = dayNumber(left.eventEnd ?? left.eventStart)
  const rightStart = dayNumber(right.eventStart)
  const rightEnd = dayNumber(right.eventEnd ?? right.eventStart)
  return leftStart <= leftEnd && rightStart <= rightEnd && leftStart <= rightEnd && rightStart <= leftEnd
}

// The one line a card emphasises: the application deadline while it is still open, else the event start.
export function opportunityNextLabel(dates: OpportunityDates, now: number): string | null {
  const { applicationEnd, eventStart } = dates
  const deadline = opportunityTime(applicationEnd, true)
  if (applicationEnd && deadline !== null && deadline >= now) {
    const days = dayNumber(applicationEnd) - seoulDay(now)
    return days === 0 ? '오늘 마감' : `신청 마감 D-${days}`
  }
  if (eventStart && opportunityTime(eventStart) !== null) {
    const days = dayNumber(eventStart) - seoulDay(now)
    if (days === 0) return '오늘 시작'
    if (days > 0) return `행사 D-${days}`
  }
  return null
}

// Unknown (null) values only match "all" (empty filter). A hybrid event is both online and in person.
export function matchesRegion(region: OpportunityRegion | null | undefined, filter: OpportunityRegion | ''): boolean {
  return !filter || region === filter
}

export function matchesMode(mode: OpportunityMode | null | undefined, filter: OpportunityMode | ''): boolean {
  return !filter || mode === filter || mode === 'HYBRID'
}
