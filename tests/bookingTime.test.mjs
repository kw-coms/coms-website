import assert from 'node:assert/strict'
import { addMinutes, currentSlot, halfHours, parseSlot, slotKey, weekStart, dayKey } from '../src/utils/bookingTime.ts'

assert.equal(addMinutes('2026-12-09T23:30', 60), '2026-12-10T00:30')
assert.equal(slotKey(parseSlot('2026-12-09T09:00')), '2026-12-09T09:00')
// Weeks start on Monday: Wed 2026-12-09 and Sun 2026-12-13 share a week; Mon 12-14 starts the next.
assert.equal(dayKey(weekStart(new Date(2026, 11, 9))), '2026-12-07')
assert.equal(dayKey(weekStart(new Date(2026, 11, 13))), '2026-12-07')
assert.equal(dayKey(weekStart(new Date(2026, 11, 14))), '2026-12-14')
assert.deepEqual(halfHours(9, 11), ['09:00', '09:30', '10:00', '10:30'])
assert.equal(currentSlot(new Date(2026, 11, 9, 14, 29)), '2026-12-09T14:00')
assert.equal(currentSlot(new Date(2026, 11, 9, 14, 30)), '2026-12-09T14:30')
console.log('bookingTime ok')
