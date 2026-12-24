import assert from 'node:assert/strict'
import { dayText, isHttps, newestFirst, nextMeeting, openHomework } from '../src/pages/study/groups/roundHelpers.ts'

assert.equal(dayText('2026-12-29'), '12월 29일 (화)')
assert.equal(isHttps('https://example.com/a'), true)
assert.equal(isHttps('HTTPS://example.com/a'), true)
for (const bad of ['https://coms.kw.ac.kr@example.com', 'https://?', 'http://example.com', 'javascript:alert(1)', 'https://', ' https://x', '//example.com']) assert.equal(isHttps(bad), false, bad)

const round = (id, date, extra = {}) => ({ id, roundNo: id, date, attendanceOpen: false, ...extra })
const rounds = [round(1, '2026-12-01'), round(3, '2026-12-30'), round(2, '2026-12-26')]
assert.deepEqual(newestFirst(rounds).map(item => item.id), [3, 2, 1])
const at = '2026-12-24T12:00:00'
assert.equal(nextMeeting(rounds, [], at).round.id, 2)
assert.equal(nextMeeting([...rounds, round(4, '2026-12-20', { attendanceOpen: true })], [], at).round.id, 4)
assert.equal(nextMeeting(rounds, [{ startsAt: '2026-12-25T19:00:00' }], at).round, undefined)
// The same day is one meeting when the round has no time of its own.
assert.equal(nextMeeting(rounds, [{ startsAt: '2026-12-26T19:00:00' }], at).round.id, 2)
// A round without a time lasts to the end of its day; one with a time is over two hours after it starts.
assert.equal(nextMeeting([round(5, '2026-12-24')], [], '2026-12-24T23:00:00').round.id, 5)
const timed = [round(5, '2026-12-24', { startTime: '09:00' }), round(6, '2026-12-31')]
assert.equal(nextMeeting(timed, [], '2026-12-24T10:30:00').round.id, 5)
assert.equal(nextMeeting(timed, [], '2026-12-24T12:00:00').round.id, 6)
// A round without a time takes the time of the meeting it belongs to, so it is over with it.
assert.equal(nextMeeting([round(7, '2026-12-24'), round(8, '2026-12-31')], [{ startsAt: '2026-12-24T09:00:00' }], '2026-12-24T12:00:00').round.id, 8)
// An earlier meeting that is over does not hide a later one the same day.
assert.equal(nextMeeting(timed, [{ startsAt: '2026-12-24T19:00:00' }], '2026-12-24T12:00:00').event.startsAt.slice(11, 13), '19')
assert.equal(nextMeeting([], [], at), null)
// Old server answers carry no homework fields: nothing to do.
assert.deepEqual(openHomework(rounds), [])
assert.deepEqual(openHomework([
  round(1, 'd', { homework: 'a' }), round(2, 'd', { homework: 'b', homeworkDueAt: '2026-12-25T23:59:00' }),
  round(3, 'd', { homework: 'c', myHomework: { note: null } }),
]).map(item => item.id), [2, 1])
