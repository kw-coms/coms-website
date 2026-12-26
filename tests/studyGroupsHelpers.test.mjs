import assert from 'node:assert/strict'
import { groupCounts, interestBars, attendancePercent, byTerm } from '../src/pages/study/groups/studyGroupHelpers.ts'

assert.deepEqual(groupCounts([{ status: 'ACTIVE' }, { status: 'RECRUITING' }, { status: 'ACTIVE' }, { status: 'PROPOSED' }]), { PROPOSED: 1, RECRUITING: 1, ACTIVE: 2, ENDED: 0 })
assert.deepEqual(interestBars({ MON_EVENING: 2, TUE_EVENING: 0, FRI_NIGHT: 1 }, 3), [
  { key: 'MON_EVENING', count: 2, width: 67 },
  { key: 'FRI_NIGHT', count: 1, width: 33 },
  { key: 'TUE_EVENING', count: 0, width: 0 },
])
assert.equal(attendancePercent({ attended: 0, eligible: 0 }), 0)
assert.equal(attendancePercent({ attended: 2, eligible: 3 }), 67)
// Finished studies stand by term, the latest first; one without a term goes last and an old spelling still sorts.
assert.deepEqual(
  byTerm([{ id: 1, term: '2025 2학기' }, { id: 2, term: null }, { id: 3, term: '2026 1학기' }, { id: 4, term: '2025 겨울방학' }, { id: 5, term: ' 2026 1학기 ' }, { id: 6, term: '2025 여름방학' }, { id: 7, term: '2025-1' }])
    .map(([term, groups]) => [term, groups.map((group) => group.id)]),
  [['2026 1학기', [3, 5]], ['2025 겨울방학', [4]], ['2025 2학기', [1]], ['2025 여름방학', [6]], ['2025-1', [7]], ['학기 미정', [2]]],
)
