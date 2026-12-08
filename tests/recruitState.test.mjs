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

// Two multi-day contests in one month keep distinct agenda keys, shared by all of a contest's day segments.
{
  const two = buildCalendarDayEvents({
    calendarMonth: month,
    externalContests: [
      { source: 'CTFTIME', title: 'A', startAt: '2026-12-11T12:00:00Z', endAt: '2026-12-13T12:00:00Z', url: 'https://ctftime.org/event/1/' },
      { source: 'CTFTIME', title: 'B', startAt: '2026-12-11T12:00:00Z', endAt: '2026-12-13T12:00:00Z', url: 'https://ctftime.org/event/2/' },
    ],
  })
  const keys = (day) => two[day].map((e) => e.activityId)
  assert.equal(new Set([...keys(11), ...keys(12), ...keys(13)]).size, 2)
  assert.equal(keys(11)[0], keys(12)[0])
}

// A contest ending exactly at 00:00 KST (15:00Z) does not take the next day; the shown end time stays 00:00.
{
  const midnight = buildCalendarDayEvents({
    calendarMonth: month,
    externalContests: [{ source: 'CTFTIME', title: 'M', startAt: '2026-12-10T03:00:00Z', endAt: '2026-12-10T15:00:00Z', url: 'https://ctftime.org/event/3/' }],
  })
  assert.equal(midnight[10].length, 1)
  assert.equal(midnight[11], undefined)
  assert.equal(midnight[10][0].endTime, '00:00')
}

// Contest links: https on the two contest sites only.
{
  const { safeContestHref } = await import('../src/utils/contestLinks.ts')
  assert.equal(safeContestHref('https://codeforces.com/contest/1'), 'https://codeforces.com/contest/1')
  assert.equal(safeContestHref('https://ctftime.org/event/1/'), 'https://ctftime.org/event/1/')
  for (const bad of ['javascript:alert(1)', 'http://codeforces.com/x', 'https://evil.example/', 'https://codeforces.com.evil.example/', 'https://u:p@ctftime.org/', '', null]) assert.equal(safeContestHref(bad), null, String(bad))
}

// The recruit page re-renders at the next boundary.
{
  const { nextRecruitBoundary } = await import('../src/utils/recruitState.ts')
  const nowMs = Date.parse('2026-12-09T03:00:00Z')
  const p = { recruitMode: 'PERIOD', recruitStartAt: '2026-12-20T09:00:00', recruitEndAt: '2026-12-27T18:00:00', recruitmentStatus: '' }
  // Seoul midnight (2026-12-09T15:00Z) comes before the start.
  assert.equal(nextRecruitBoundary(p, nowMs), Date.parse('2026-12-09T15:00:00Z'))
  assert.equal(nextRecruitBoundary({ ...p, recruitMode: 'CLOSED' }, nowMs), null)
  assert.equal(nextRecruitBoundary(p, Date.parse('2026-12-27T08:59:30Z')), Date.parse('2026-12-27T09:00:00Z'))
}

// A 48-hour CTF is in progress at noon on its middle day (the day segment's own clock times must not decide).
{
  const { isExternalOngoing } = await import('../src/utils/monthlyCalendar.ts')
  const ctf = buildCalendarDayEvents({
    calendarMonth: month,
    externalContests: [{ source: 'CTFTIME', title: 'Long', startAt: '2026-12-09T15:00:00Z', endAt: '2026-12-11T15:00:00Z', url: 'https://ctftime.org/event/9/' }],
  })
  const middle = ctf[11][0]
  assert.equal(isExternalOngoing(middle, Date.parse('2026-12-10T03:00:00Z')), true)
  assert.equal(isExternalOngoing(middle, Date.parse('2026-12-08T03:00:00Z')), false)
  assert.equal(isExternalOngoing(middle, Date.parse('2026-12-11T15:00:00Z')), false)
}

// Multi-day lengths keep the leftover minutes.
assert.equal(formatContestDuration('2026-12-09T00:00:00Z', '2026-12-10T00:30:00Z'), '1일 30분')
assert.equal(formatContestDuration('2026-12-09T00:00:00Z', '2026-12-11T02:15:00Z'), '2일 2시간 15분')
assert.equal(formatContestDuration('2026-12-09T00:00:00Z', '2026-12-09T02:00:00Z'), '2시간')
