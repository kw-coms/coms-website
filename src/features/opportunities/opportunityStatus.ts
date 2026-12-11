import type { Opportunity, OpportunityDates, OpportunityMode, OpportunityRegion } from '../../services/opportunityApi'

export type OpportunityPhase = 'upcoming' | 'ongoing' | 'ended' | 'unknown'
export type OpportunityApplyStatus = 'planned' | 'open' | 'closed' | 'running' | 'ended' | 'unknown'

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
  let overall: OpportunityApplyStatus = 'unknown'
  if (event === 'ended') overall = 'ended'
  else if (application === 'upcoming') overall = 'planned'
  else if (application === 'ongoing') overall = 'open'
  else if (event === 'ongoing') overall = 'running'
  else if (application === 'ended') overall = 'closed'
  return { application, event, overall }
}

export function isJoinableListItem(dates: OpportunityDates, now: number): boolean {
  const { event, overall } = opportunityPhases(dates, now)
  return overall === 'planned' || overall === 'open' || (overall === 'unknown' && event !== 'ongoing')
}

const statusOrder: Record<OpportunityApplyStatus, number> = {
  open: 0, planned: 1, unknown: 2, running: 3, closed: 4, ended: 5,
}
const comparePublication = (a: Opportunity, b: Opportunity) =>
  (Date.parse(b.publishedAt ?? '') || 0) - (Date.parse(a.publishedAt ?? '') || 0) || a.id - b.id

export function deadlineWithinWeek(dates: OpportunityDates, now: number): boolean {
  const end = opportunityTime(dates.applicationEnd, true)
  const start = opportunityTime(dates.applicationStart)
  return opportunityPhases(dates, now).overall === 'open'
    && end !== null && end >= now && end <= now + 7 * 24 * 60 * 60 * 1000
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
  const group = (item: Opportunity, status: OpportunityApplyStatus) => {
    if (status === 'open' && opportunityTime(item.applicationEnd, true) !== null) return 0
    if (status === 'planned') return 1
    return 2
  }
  const leftGroup = group(a, first)
  const rightGroup = group(b, second)
  if (leftGroup !== rightGroup) return leftGroup - rightGroup
  if (first !== second) return statusOrder[first] - statusOrder[second]
  const dateFor = (item: Opportunity, status: OpportunityApplyStatus) => {
    if (status === 'open') return opportunityTime(item.applicationEnd, true)
    if (status === 'planned') return opportunityTime(item.applicationStart)
    if (status === 'ended') return opportunityTime(item.eventEnd, true)
    if (status === 'closed') return opportunityTime(item.applicationEnd, true)
    return opportunityTime(item.eventStart) ?? opportunityTime(item.eventEnd, true)
  }
  const left = dateFor(a, first)
  const right = dateFor(b, second)
  if (left !== null && right !== null && left !== right) return first === 'ended' || first === 'closed' ? right - left : left - right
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

const monthDay = (value: string) => `${Number(value.slice(5, 7))}/${value.slice(8, 10)}`

export function opportunityNextLabel(dates: OpportunityDates, now: number): string {
  const status = opportunityPhases(dates, now).overall
  if (status === 'planned') return `신청 예정 · ${monthDay(dates.applicationStart!)} 오픈`
  if (status === 'open') {
    if (!dates.applicationEnd || opportunityTime(dates.applicationEnd, true) === null) return '신청 중'
    const days = dayNumber(dates.applicationEnd) - seoulDay(now)
    return days === 0 ? '신청 중 · 오늘 마감' : `신청 중 · D-${days}`
  }
  if (status === 'closed') return dates.eventStart && opportunityTime(dates.eventStart) !== null
    ? `신청 마감 · 행사 ${monthDay(dates.eventStart)}` : '신청 마감'
  if (status === 'running') return '행사 진행 중'
  if (status === 'ended') return '종료'
  if (!dates.eventStart || opportunityTime(dates.eventStart) === null) return '신청 기간 미정'
  const days = dayNumber(dates.eventStart) - seoulDay(now)
  return days <= 0 ? '신청 기간 미정 · 행사 오늘' : `신청 기간 미정 · 행사 D-${days}`
}

// Unknown (null) values only match "all" (empty filter). A hybrid event is both online and in person.
export function matchesRegion(region: OpportunityRegion | null | undefined, filter: OpportunityRegion | ''): boolean {
  return !filter || region === filter
}

export function matchesMode(mode: OpportunityMode | null | undefined, filter: OpportunityMode | ''): boolean {
  return !filter || mode === filter || mode === 'HYBRID'
}
