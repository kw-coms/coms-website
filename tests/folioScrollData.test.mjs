import assert from 'node:assert/strict'
const { projectMix, summarizeTimeline, studyMap } = await import('../src/pages/home/folioScrollData.ts')
const { STUDIES } = await import('../src/pages/study/studies.ts')
const { ROADMAP_EDGES } = await import('../src/pages/study/roadmap/roadmapData.ts')

// Shape copied from the live /api/club-activities/timeline response a guest gets: a term and a status, no calendar date.
const real = [
  { id: 11, title: '종강총회 · 에버랜드', kind: 'ACTIVITY', category: 'EVENT', categoryName: '행사', kindLabel: '행사', resolvedStatus: 'PLANNED', dateLabel: '2026 2학기', timelineTerm: '2026 2학기' },
  { id: 9, title: '아두이노 · 알고리즘 스터디', kind: 'ACTIVITY', categoryName: '스터디', kindLabel: '스터디', resolvedStatus: 'LIVE', dateLabel: '2026 2학기', timelineTerm: '2026 2학기' },
  { id: 8, title: '해커톤 결과 · 시상 공지', kind: 'ACTIVITY', categoryName: '성과', kindLabel: '해커톤', resolvedStatus: 'DONE', dateLabel: '평가 완료 후', timelineTerm: '2026 2학기' },
]
const s = summarizeTimeline(real)
assert.deepEqual([s.total, s.live, s.planned, s.done, s.term], [3, 1, 1, 1, '2026 2학기'])
assert.deepEqual(s.rows.map((r) => r.status), ['live', 'planned', 'done'])
assert.equal(s.rows[2].when, '평가 완료 후')
assert.equal(summarizeTimeline([{ ...real[0], eventDate: '2026-12-24' }]).rows[0].when, '2026-12-24')
assert.equal(summarizeTimeline([{ ...real[0], title: ' ' }, { ...real[0], resolvedStatus: 'X' }]).total, 0)
assert.equal(summarizeTimeline(undefined).total, 0)

const mix = projectMix([{ category: 'WEBSITE', categoryName: '웹사이트' }, { category: 'GAME', categoryName: '게임' }, { category: 'WEBSITE', categoryName: '웹사이트' }, {}])
assert.deepEqual(mix.map((m) => [m.name, m.count]), [['웹사이트', 2], ['게임', 1]])
assert.deepEqual(projectMix(null), [])
// The 04 map: every study has a place, the groups hold every study once, and the lines are exactly the roadmap's recommended order.
const map = studyMap()
const ids = STUDIES.map((study) => study.id).sort()
assert.deepEqual(Object.keys(map.pos).sort(), ids)
assert.deepEqual(map.groups.flatMap((g) => g.courses).sort(), ids)
assert.equal(map.edges.length, ROADMAP_EDGES.length)
assert.ok(map.edges.every((e) => map.pos[e.from] && map.pos[e.to]))
console.log('folioScrollData tests passed')
