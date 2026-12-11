import assert from 'node:assert/strict'
import { compareOpportunitiesDeadline, compareOpportunitiesSoon, deadlineWithinWeek, isJoinableListItem, matchesMode, matchesRegion, opportunityNextLabel, opportunityPhases, opportunityTime, periodPhase, sharesEventDate } from '../src/features/opportunities/opportunityStatus.ts'

const seoul = value => Date.parse(value + '+09:00')
const dates = {
  applicationStart: '2026-11-24', applicationEnd: '2026-11-24',
  eventStart: '2026-11-27T10:00', eventEnd: '2026-11-29',
}
assert.equal(opportunityTime('2026-11-24'), seoul('2026-11-24T00:00:00'))
assert.equal(opportunityTime('2026-11-24', true), seoul('2026-11-24T23:59:59.999'))
assert.equal(periodPhase('2026-11-24', '2026-11-24', seoul('2026-11-24T23:59:59')), 'ongoing')
assert.equal(periodPhase('2026-11-24', '2026-11-24', seoul('2026-11-25T00:00:00')), 'ended')
assert.deepEqual(opportunityPhases(dates, seoul('2026-11-24T12:00:00')),
  { application: 'ongoing', event: 'upcoming', overall: 'open' })
assert.deepEqual(opportunityPhases(dates, seoul('2026-11-28T12:00:00')),
  { application: 'ended', event: 'ongoing', overall: 'running' })
assert.equal(periodPhase(null, '2026-11-24T18:00', seoul('2026-11-24T17:59')), 'ongoing')
assert.equal(periodPhase(null, null, Date.now()), 'unknown')

const item = (id, eventStart, eventEnd) => ({ id, applicationStart: null, applicationEnd: null,
  eventStart, eventEnd, publishedAt: '2026-11-20T00:00:00Z' })
const now = seoul('2026-11-24T12:00:00')
const status = (patch, at = now) => opportunityPhases({
  applicationStart: null, applicationEnd: null, eventStart: null, eventEnd: null, ...patch,
}, at).overall
assert.equal(status({ eventEnd: '2026-11-23', applicationEnd: '2026-11-30' }), 'ended', 'an ended event wins over open application')
assert.equal(status({ applicationStart: '2026-11-25', eventStart: '2026-11-20', eventEnd: '2026-11-30' }), 'planned', 'future application wins over running event')
assert.equal(status({ applicationEnd: '2026-11-25', eventStart: '2026-11-20', eventEnd: '2026-11-30' }), 'open', 'documented registration while running stays open')
assert.equal(status({ eventStart: '2026-11-20', eventEnd: '2026-11-30' }), 'running')
assert.equal(status({ applicationEnd: '2026-11-23', eventStart: '2026-11-25' }), 'closed')
assert.equal(status({ eventStart: '2026-11-25' }), 'unknown')
assert.equal(status({}), 'unknown')
assert.equal(status({ applicationStart: '2026-11-25' }, seoul('2026-11-24T23:59:59')), 'planned')
assert.equal(status({ applicationStart: '2026-11-25' }, seoul('2026-11-25T00:00:00')), 'open')
assert.equal(status({ applicationEnd: '2026-11-24' }, seoul('2026-11-24T23:59:59')), 'open')
assert.equal(status({ applicationEnd: '2026-11-24' }, seoul('2026-11-25T00:00:00')), 'closed')
assert.equal(isJoinableListItem({ applicationStart: null, applicationEnd: null, eventStart: '2026-11-25', eventEnd: null }, now), true)
assert.equal(isJoinableListItem({ applicationStart: null, applicationEnd: null, eventStart: '2026-11-20', eventEnd: '2026-11-30' }, now), false)
assert.equal(sharesEventDate(dates, item(1, '2026-11-29T20:00', null)), true)
assert.equal(sharesEventDate(dates, item(2, '2026-11-30', null)), false)
assert.equal(sharesEventDate(dates, item(3, null, '2026-11-27')), false)
assert.equal(sharesEventDate(dates, item(4, '2026-11-29', '2026-11-28')), false)
assert.equal(sharesEventDate(item(5, '2026-11-27T00:30', null), item(6, '2026-11-27T20:00', null)), true)
const ordered = [item(1, '2026-11-27', '2026-11-27'), item(2, '2026-11-23', '2026-11-25'),
  item(3, '2026-11-20', '2026-11-21')].sort((a, b) => compareOpportunitiesSoon(a, b, now))
assert.deepEqual(ordered.map(entry => entry.id), [1, 2, 3])
const applicationOrdered = [
  { ...item(4, '2026-12-28', null), applicationStart: '2026-11-20' },
  { ...item(5, '2026-12-28', null), applicationStart: '2026-12-01' },
  { ...item(6, '2026-12-28', null), applicationEnd: '2026-11-30' },
].sort((a, b) => compareOpportunitiesSoon(a, b, now))
assert.deepEqual(applicationOrdered.map(entry => entry.id), [6, 5, 4], 'dated deadline precedes planned opening and open applications with no deadline')

const deadlineNow = seoul('2026-11-24T12:00:00')
const deadline = (applicationEnd, applicationStart = null, eventStart = null) => ({
  applicationStart, applicationEnd, eventStart, eventEnd: null,
})
assert.equal(deadlineWithinWeek(deadline('2026-12-01T12:00'), deadlineNow), true, 'exactly 168 hours is included')
assert.equal(deadlineWithinWeek(deadline('2026-12-01T12:01'), deadlineNow), false)
assert.equal(deadlineWithinWeek(deadline('2026-11-24T11:59'), deadlineNow), false)
assert.equal(deadlineWithinWeek(deadline(null), deadlineNow), false)
assert.equal(deadlineWithinWeek(deadline('2026-11-25', '2026-11-25'), deadlineNow), false, 'future application start is excluded')
assert.equal(deadlineWithinWeek(deadline('2026-11-25', null, '2020-01-01'), deadlineNow), true, 'an event without an end may still accept applications')
assert.equal(deadlineWithinWeek({ ...deadline('2026-11-25'), eventEnd: '2026-11-23' }, deadlineNow), false, 'an ended event cannot accept applications')
assert.equal(deadlineWithinWeek(deadline('2026-12-01'), seoul('2026-11-24T23:30')), false, 'Seoul date-only deadline is beyond 168 hours')
assert.equal(deadlineWithinWeek(deadline('2026-12-01'), seoul('2026-11-25T00:30')), true, 'Seoul midnight moves it inside 168 hours')

const deadlineItem = (id, applicationEnd, publishedAt = '2026-11-20T00:00:00Z') => ({
  ...item(id, null, null), applicationEnd, publishedAt,
})
const deadlineOrdered = [
  deadlineItem(1, null), deadlineItem(2, '2026-11-23'), deadlineItem(3, '2026-11-26'),
  deadlineItem(4, '2026-11-25'), deadlineItem(5, '2026-11-21'), deadlineItem(6, '2026-11-25', '2026-11-22T00:00:00Z'),
  deadlineItem(7, '2026-11-25', '2026-11-22T00:00:00Z'),
].sort((a, b) => compareOpportunitiesDeadline(a, b, deadlineNow))
assert.deepEqual(deadlineOrdered.map(entry => entry.id), [6, 7, 4, 3, 2, 5, 1])

const noDates = { applicationStart: null, applicationEnd: null, eventStart: null, eventEnd: null }
const label = (patch, at) => opportunityNextLabel({ ...noDates, ...patch }, seoul(at))
assert.equal(label({ applicationEnd: '2026-11-27' }, '2026-11-24T12:00'), '신청 중 · D-3')
assert.equal(label({ applicationEnd: '2026-11-24' }, '2026-11-24T23:00'), '신청 중 · 오늘 마감')
assert.equal(label({ applicationEnd: '2026-11-24T10:00' }, '2026-11-24T11:00'), '신청 마감')
// At 00:30 in Seoul, a date-only event has already started.
assert.equal(label({ eventStart: '2026-11-25' }, '2026-11-25T00:30'), '행사 진행 중')
assert.equal(label({ applicationEnd: '2026-11-23', eventStart: '2026-11-29' }, '2026-11-24T12:00'), '신청 마감 · 행사 11/29')
assert.equal(label({ applicationEnd: '2026-11-30', eventStart: '2026-12-05' }, '2026-11-24T12:00'), '신청 중 · D-6')
assert.equal(label({ eventStart: '2026-11-24T19:00' }, '2026-11-24T08:00'), '신청 기간 미정 · 행사 오늘')
assert.equal(label({ eventStart: '2026-11-20' }, '2026-11-24T12:00'), '행사 진행 중')
assert.equal(label({}, '2026-11-24T12:00'), '신청 기간 미정')
// A future event alone does not establish when applications open.
assert.equal(label({ eventStart: '2026-11-25' }, '2026-11-24T23:30'), '신청 기간 미정 · 행사 D-1')
assert.equal(label({ eventStart: '2026-12-10' }, '2026-11-24T12:00'), '신청 기간 미정 · 행사 D-16')
assert.equal(label({ eventStart: 'invalid' }, '2026-11-24T12:00'), '신청 기간 미정')
assert.equal(label({ applicationStart: '2026-12-20' }, '2026-11-24T23:30'), '신청 예정 · 12/20 오픈')
assert.equal(label({ applicationStart: '2026-11-20', applicationEnd: 'invalid' }, '2026-11-24T12:00'), '신청 중')
assert.equal(label({ applicationEnd: '2026-11-23', eventStart: 'invalid' }, '2026-11-24T12:00'), '신청 마감')

assert.equal(matchesRegion(null, ''), true)
assert.equal(matchesRegion(null, 'DOMESTIC'), false)
assert.equal(matchesRegion('OVERSEAS', 'DOMESTIC'), false)
assert.equal(matchesRegion('DOMESTIC', 'DOMESTIC'), true)
assert.equal(matchesMode(null, ''), true)
assert.equal(matchesMode(null, 'ONLINE'), false)
assert.equal(matchesMode('ONLINE', 'OFFLINE'), false)
assert.equal(matchesMode('HYBRID', 'ONLINE'), true)
assert.equal(matchesMode('HYBRID', 'OFFLINE'), true)
console.log('opportunity Seoul lifecycle and ordering passed')
