import assert from 'node:assert/strict'
import { addDays, addMinutes, currentSlot, endTimesFrom, halfHours, lengthsFrom, scheduleFrom, seoulMinute, seoulToday, weekStart, weekday } from '../src/utils/bookingTime.ts'

assert.equal(addMinutes('2026-12-09T23:30', 60), '2026-12-10T00:30')
// Weeks start on Monday: Wed 2026-12-09 and Sun 2026-12-13 share a week; Mon 12-14 starts the next.
assert.equal(weekStart('2026-12-09'), '2026-12-07')
assert.equal(weekStart('2026-12-13'), '2026-12-07')
assert.equal(weekStart('2026-12-14'), '2026-12-14')
assert.equal(weekday('2026-12-14'), 0)
assert.equal(addDays('2026-12-30', 3), '2027-01-02')
assert.deepEqual(halfHours(9, 11), ['09:00', '09:30', '10:00', '10:30'])
// Seoul is UTC+9 with no daylight saving: Sunday 15:00 UTC is already Monday 00:00 in Seoul, whatever the browser's zone.
const sundayUtc = new Date(Date.UTC(2026, 11, 13, 15, 0))
assert.equal(seoulToday(sundayUtc), '2026-12-14')
assert.equal(seoulMinute(sundayUtc), '2026-12-14T00:00')
assert.equal(weekStart(seoulToday(sundayUtc)), '2026-12-14')
assert.equal(currentSlot(new Date(Date.UTC(2026, 11, 9, 5, 29))), '2026-12-09T14:00')
assert.equal(currentSlot(new Date(Date.UTC(2026, 11, 9, 5, 30))), '2026-12-09T14:30')
// Starting at 21:30 only 30 minutes fit before 22:00; the block form offers the same.
const early = new Date(Date.UTC(2026, 11, 9, 0, 0))
assert.deepEqual(lengthsFrom('2026-12-10T21:30', early), [30])
assert.deepEqual(lengthsFrom('2026-12-10T19:00', early), [30, 60, 90, 120, 150, 180])
assert.deepEqual(lengthsFrom('2026-12-10T20:00', early), [30, 60, 90, 120])
assert.deepEqual(endTimesFrom('21:30'), ['22:00'])
assert.deepEqual(endTimesFrom('18:00'), ['18:30', '19:00', '19:30', '20:00', '20:30', '21:00'])
// Nothing fits beyond the 14-day booking horizon.
assert.deepEqual(lengthsFrom('2026-12-30T10:00', early), [])
// Tuesday 12-08: last Sunday 12-06 sits in the week of 12-01, which a member may open but only from 12-01 on (today-7).
assert.equal(scheduleFrom('2026-12-01', '2026-12-08', false), '2026-12-01')
assert.equal(scheduleFrom('2026-11-30', '2026-12-08', false), '2026-12-01')
assert.equal(scheduleFrom('2026-11-30', '2026-12-08', true), '2026-11-30')
console.log('bookingTime ok')
