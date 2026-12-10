import assert from 'node:assert/strict'
const { monthStrip, summarizeTimeline } = await import('../src/pages/home/folioScrollData.ts')

const items = [
  { id: 1, title: 'a', kind: 'X', resolvedStatus: 'DONE', eventDate: '2026-10-02' },
  { id: 2, title: 'b', kind: 'X', resolvedStatus: 'DONE', eventDate: '2026-10-20' },
  { id: 3, title: 'c', kind: 'X', resolvedStatus: 'PLANNED', eventDate: '2027-01-10' },
  { id: 4, title: 'd', kind: 'X', resolvedStatus: 'DONE', eventDate: 'garbage' },
]
const strip = monthStrip(items, new Date(2026, 11, 10))
assert.equal(strip.length, 12)
assert.equal(strip.at(-1).key, '2027-01')
assert.equal(strip.at(-1).ahead, 1)
assert.equal(strip.find((c) => c.key === '2026-10').done, 2)
assert.equal(monthStrip(undefined, new Date(2026, 0, 5)).at(-1).key, '2026-01')
assert.equal(summarizeTimeline(items).done, 3)
console.log('folioScrollData tests passed')
