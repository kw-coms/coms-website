import assert from 'node:assert/strict'
const { projectMix, summarizeTimeline, studyMap, summarizeAlbums, summarizeRecords, summarizeCohorts, summarizeHackathon, summarizeSponsors, summarizeNotices } = await import('../src/pages/home/kit/summaries.ts')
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
// Optional blocks: null when empty or malformed, one populated case each.
const album = (id, o = {}) => ({ id, title: `앨범${id}`, publicAlbum: true, photoCount: 3, coverPhotoId: 100 + id, createdAt: `2026-0${id}-01T00:00:00Z`, eventDate: null, ...o })
assert.equal(summarizeAlbums([]), null)
assert.equal(summarizeAlbums(undefined), null)
assert.equal(summarizeAlbums([album(1, { coverPhotoId: null }), album(2, { publicAlbum: false })]), null)
const al = summarizeAlbums([album(1), album(3), album(2, { coverPhotoId: null })], 5)
assert.deepEqual(al.photos.map((p) => [p.photoId, p.to]), [[103, '/albums/3'], [101, '/albums/1']])
assert.equal(al.photoTotal, 6)

assert.equal(summarizeRecords({ records: [], stats: { total: 0 } }), null)
assert.equal(summarizeRecords(null), null)
const rec = (id, awardedOn, category = 'HACKATHON') => ({ id, title: `기록${id}`, awardedOn, category })
const rs = summarizeRecords({ records: [rec(1, '2025-05-01'), rec(2, '2026-03-01'), rec(3, '2024-01-01'), rec(4, '2023-01-01')], stats: { total: 9 } })
assert.equal(rs.total, 9)
assert.deepEqual(rs.latest.map((r) => r.id), [2, 1, 3])
assert.equal(rs.latest[0].kind, '해커톤')

assert.equal(summarizeCohorts([]), null)
assert.equal(summarizeCohorts([{ generation: '19기', members: 0 }]), null)
assert.deepEqual(summarizeCohorts([{ generation: '60기', members: 12 }, { generation: '19기', members: 5 }, { generation: '30기', members: 0 }]), { founded: 1969, oldest: 19, newest: 60, generations: 2, members: 17, to: '/cohorts' })

assert.equal(summarizeHackathon([]), null)
assert.equal(summarizeHackathon(undefined), null)
const hk = summarizeHackathon([{ id: 1, title: '봄 해커톤', year: 2026, semester: 1, status: 'DONE' }, { id: 2, title: '가을 해커톤', year: 2026, semester: 2, status: 'IN_PROGRESS' }])
assert.deepEqual([hk.id, hk.state, hk.to], [2, '진행 중', '/hackathon/2'])

assert.equal(summarizeSponsors([]), null)
assert.equal(summarizeSponsors([{ id: 1, name: '빈 등급', sponsors: [] }]), null)
const sp = summarizeSponsors([{ id: 1, name: '골드', sponsors: [{ id: 5, name: 'ACME', logoUrl: '/api/sponsors/images/3', linkUrl: 'https://acme.test', anonymous: false }, { id: 6, name: '개인', logoUrl: null, linkUrl: 'javascript:x', anonymous: false }] }])
assert.equal(summarizeSponsors([{ id: 1, name: '골드', sponsors: [{ id: 5, name: '비밀', anonymous: true }, { id: 6, name: '익명 후원자', anonymous: false }] }]), null)
assert.equal(sp.count, 2)
assert.deepEqual(sp.sponsors.map((x) => x.href), ['https://acme.test', null])

assert.equal(summarizeNotices([]), null)
assert.equal(summarizeNotices({ not: 'a list' }), null)
assert.deepEqual(summarizeNotices([{ id: 3, title: '공지', createdAt: '2026-12-01' }, { id: 2, title: ' ' }, { id: 1, title: '또' }, { id: 0, title: '셋' }]).map((n) => n.to), ['/notices/3', '/notices/1'])

console.log('folioScrollData tests passed')
