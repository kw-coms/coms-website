import assert from 'node:assert/strict'
import { recruitState } from '../src/utils/recruitState.ts'
import { buildCalendarDayEvents, formatContestDuration, kstParts } from '../src/utils/monthlyCalendar.ts'
import { recruitHeading } from '../src/data/recruitFacts.ts'

const base = { recruitmentStatus: '아무 문구', recruitCohort: '60기', recruitmentPeriod: '', recruitFee: '', recruitRoom: '', recruitHeadline: '지금 60기 상시 모집 중' }
// 2026-12-09 12:00 KST
const now = new Date('2026-12-09T03:00:00Z')

// The admin's mode decides, whatever the status text says.
assert.deepEqual(recruitState({ ...base, recruitMode: 'ALWAYS_OPEN', recruitmentStatus: '모집 마감' }, now), { phase: 'always', label: '상시 모집 중', canApply: true, offerAlert: false })
assert.equal(recruitState({ ...base, recruitMode: 'CLOSED', recruitmentStatus: '상시 모집 중' }, now).canApply, false)
assert.equal(recruitState({ ...base, recruitMode: 'CLOSED' }, now).offerAlert, true)

const period = (start, end) => recruitState({ ...base, recruitMode: 'PERIOD', recruitStartAt: start, recruitEndAt: end }, now)
assert.equal(period('2026-12-20T09:00:00', '2026-12-27T18:00:00').label, '모집 예정 (12월 20일 시작)')
assert.equal(period('2026-12-20T09:00:00', '2026-12-27T18:00:00').offerAlert, true)
assert.equal(period('2026-12-01T09:00:00', '2026-12-12T18:00:00').label, '모집 중 · D-3')
assert.equal(period('2026-12-01T09:00:00', '2026-12-09T18:00:00').label, '모집 중 · 오늘 마감')
assert.equal(period('2026-12-01T09:00:00', '2026-12-05T18:00:00').label, '모집 마감')
// Boundaries are in Seoul time: 11:59 is before a 12:00 start, 12:00 is in.
assert.equal(recruitState({ ...base, recruitMode: 'PERIOD', recruitStartAt: '2026-12-09T12:00', recruitEndAt: '2026-12-10T12:00' }, new Date('2026-12-09T02:59:00Z')).phase, 'upcoming')
assert.equal(recruitState({ ...base, recruitMode: 'PERIOD', recruitStartAt: '2026-12-09T12:00', recruitEndAt: '2026-12-10T12:00' }, new Date('2026-12-09T03:00:00Z')).phase, 'open')
// A period without both ends is treated as closed rather than open.
assert.equal(recruitState({ ...base, recruitMode: 'PERIOD' }, now).canApply, false)

// No mode (old payload): the status text still decides.
assert.equal(recruitState({ ...base, recruitmentStatus: '모집 마감' }, now).offerAlert, true)
assert.equal(recruitState({ ...base, recruitmentStatus: '60기 모집 중' }, now).canApply, true)
assert.equal(recruitHeading({ ...base, recruitMode: 'ALWAYS_OPEN' }), '60기 상시 모집 중')

// External contests: UTC instants land on the Seoul day, with Seoul clock times.
assert.deepEqual(kstParts('2026-12-11T12:00:00Z'), { date: '2026-12-11', time: '21:00' })
assert.deepEqual(kstParts('2026-12-11T16:30:00Z'), { date: '2026-12-12', time: '01:30' })
assert.equal(formatContestDuration('2026-12-11T12:00:00Z', '2026-12-13T18:00:00Z'), '2일 6시간')
assert.equal(formatContestDuration('2026-12-15T14:35:00Z', '2026-12-15T16:35:00Z'), '2시간')

const days = Array.from({ length: 31 }, (_, i) => i + 1)
const month = { year: 2026, month: 11, days }
const events = buildCalendarDayEvents({
  calendarMonth: month,
  externalContests: [
    { source: 'CTFTIME', title: '테스트 CTF', startAt: '2026-12-11T12:00:00Z', endAt: '2026-12-13T12:00:00Z', url: 'https://ctftime.org/event/1/' },
    { source: 'CODEFORCES', title: 'Round', startAt: '2026-12-15T14:35:00Z', endAt: '2026-12-15T16:35:00Z', url: 'https://codeforces.com/contest/1' },
  ],
})
assert.equal(events[11][0].title, '테스트 CTF')
assert.equal(events[11][0].external, true)
assert.equal(events[11][0].sourceLabel, 'CTF')
assert.equal(events[11][0].timeLabel, 'KST 21:00~21:00')
assert.equal(events[12][0].segment, 'middle')
assert.equal(events[13][0].segment, 'end')
// 14:35Z is 23:35 on the 15th in Seoul.
assert.equal(events[15][0].title, 'Round')
assert.equal(events[15][0].startTime, '23:35')
assert.equal(events[15][0].sourceLabel, 'CF')

console.log('recruitState tests passed')
