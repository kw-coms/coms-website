import assert from 'node:assert/strict'
import { test } from 'node:test'
import { STUDIES } from '../src/pages/study/studies.ts'
import { ROADMAP_EDGES, ROADMAP_TRACKS } from '../src/pages/study/roadmap/roadmapData.ts'
import { CENTER_R, allKeys, bounds, chainOf, courseIds, courses, crossings, edges, firstOpenChapter, isFinished, isNextUp, isWalked, overallCounts, overallPercent, percentOf, pos, sanitizeProgress, sizeOf, tracks } from '../src/pages/study/roadmap/roadmapModel.ts'

test('every study course sits on exactly one track, and only study courses are on the map', () => {
  const placed = ROADMAP_TRACKS.flatMap((track) => track.courses)
  assert.deepEqual([...placed].sort(), STUDIES.map((study) => study.id).sort())
  assert.equal(new Set(placed).size, placed.length)
  for (const id of courseIds) assert.ok(courses[id].chapters.length > 0, `${id} has chapters`)
})

// The order lines, from what each course teaches (chapter titles in studyOutline.ts). Changing a line is a decision: update this list on purpose.
const EXPECTED_EDGES = [
  'security>web-hacking', 'web>web-hacking', 'security>app-hacking', 'reversing>app-hacking', 'security>system-hacking', 'security>log-analysis',
  'security>forensics', 'security>misc', 'c>reversing', 'reversing>pwnable',
  'cs-basics>security', 'linux-basics>security', 'cs-basics>c',
  'c>c-intermediate', 'web>web-intermediate', 'python>python-intermediate', 'sql>sql-intermediate',
  'security>crypto', 'cs-basics>crypto',
  'java>java-intermediate', 'git>git-intermediate', 'android>app-intermediate', 'app>app-intermediate', 'security>network', 'security>secure-coding',
  'c>cpp', 'crypto>crypto-math', 'python-intermediate>python-advanced',
  'python>algo-basics', 'algo-basics>algo-intermediate', 'algo-basics>algo-math',
  'java-intermediate>java-advanced', 'web-intermediate>web-advanced', 'sql-intermediate>sql-advanced',
  'algo-intermediate>algo-advanced', 'cpp>cpp-modern', 'c-intermediate>cpp-modern',
  'c-intermediate>linux-systems', 'linux-basics>linux-systems',
]

test('the order lines are exactly the agreed set, each joins two known courses, with a reason and no cycle', () => {
  const known = new Set(courseIds)
  assert.deepEqual(ROADMAP_EDGES.map(([from, to]) => `${from}>${to}`).sort(), [...EXPECTED_EDGES].sort())
  for (const [from, to, why] of ROADMAP_EDGES) {
    assert.ok(known.has(from) && known.has(to), `${from} > ${to}`)
    assert.notEqual(from, to)
    assert.ok(why.trim().length > 10, `${from} > ${to} has a reason`)
  }
  for (const id of courseIds) assert.ok(!chainUp(id).has(id), `${id} is its own ancestor`)
  function chainUp(id) {
    const up = new Set()
    const walk = (c) => ROADMAP_EDGES.filter((e) => e[1] === c).forEach((e) => { if (!up.has(e[0])) { up.add(e[0]); walk(e[0]) } })
    walk(id)
    return up
  }
})

test('the fitted bounds hold every edge curve, so the stage never clips a line', () => {
  const box = bounds(allKeys, true)
  for (const edge of edges) {
    for (const part of edge.d.slice(1).split('L')) {
      const [x, y] = part.split(' ').map(Number)
      assert.ok(x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1, `${edge.key} leaves the bounds at ${x},${y}`)
    }
  }
})

test('course and track boxes never overlap and every edge has a drawable path', () => {
  const box = bounds(allKeys)
  assert.ok(box.x1 - box.x0 <= 2400, 'map fits the allowed width')
  assert.ok(box.y1 - box.y0 <= 1400, 'map fits the allowed height')
  const keys = [...courseIds, ...tracks.map((track) => `track:${track.id}`)]
  for (let i = 0; i < keys.length; i++) {
    for (let j = i + 1; j < keys.length; j++) {
      const a = pos[keys[i]]
      const b = pos[keys[j]]
      assert.ok(Number.isFinite(a.x) && Number.isFinite(a.y))
      const sa = sizeOf(keys[i])
      const sb = sizeOf(keys[j])
      const clear = Math.abs(a.x - b.x) >= (sa.w + sb.w) / 2 + 8 || Math.abs(a.y - b.y) >= (sa.h + sb.h) / 2 + 8
      assert.ok(clear, `${keys[i]} overlaps ${keys[j]}`)
    }
  }
  // The centre circle is a node too.
  for (const key of keys) {
    const p = pos[key]
    const s = sizeOf(key)
    const nx = Math.max(Math.abs(p.x) - s.w / 2, 0)
    const ny = Math.max(Math.abs(p.y) - s.h / 2, 0)
    assert.ok(Math.hypot(nx, ny) >= CENTER_R + 8, `${key} touches the centre circle`)
  }
})

test('every edge path has real line segments, ends where it should, and runs through no other node', () => {
  assert.equal(edges.length, tracks.length + tracks.reduce((n, t) => n + t.courses.filter((id) => !ROADMAP_EDGES.some((e) => e[1] === id && tracks.find((x) => x.id === t.id).courses.includes(e[0]))).length, 0) + ROADMAP_EDGES.length)
  for (const edge of edges) {
    assert.match(edge.d, /^M-?\d+(\.\d+)? -?\d+(\.\d+)?(L-?\d+(\.\d+)? -?\d+(\.\d+)?)+$/, `${edge.key} has at least one segment`)
    const pts = edge.d.slice(1).split('L').map((p) => p.split(' ').map(Number))
    assert.ok(pts.every((p) => p.every(Number.isFinite)), edge.key)
    assert.ok(pts.length >= 3, `${edge.key} is long enough to show`)
    assert.deepEqual(crossings(edge.from, edge.to, edge.d), [], `${edge.key} runs through another node`)
  }
})

test('no curve swings out past the box of the nodes: the first view is centred on the nodes and the stage would clip it', () => {
  const box = bounds(allKeys)
  for (const edge of edges) {
    for (const part of edge.d.slice(1).split('L')) {
      const [x, y] = part.split(' ').map(Number)
      assert.ok(x >= box.x0 - 1 && x <= box.x1 + 1 && y >= box.y0 - 1 && y <= box.y1 + 1, `${edge.key} leaves the node box`)
    }
  }
})

test('a guest sees no progress and no recommendation', () => {
  assert.equal(overallPercent(null), 0)
  for (const id of courseIds) { assert.equal(percentOf(null, id), 0); assert.equal(isNextUp(null, id), false) }
})

const all = (id) => courses[id].chapters.map((chapter) => chapter.id)

test('next up means not started, has prerequisites, and every prerequisite is finished', () => {
  const member = { web: all('web'), security: all('security'), python: all('python').slice(0, 3) }
  assert.equal(percentOf(member, 'web'), 100)
  assert.equal(isNextUp(member, 'web-hacking'), true) // needs web and security, both done
  assert.equal(isNextUp(member, 'system-hacking'), true) // needs security only
  assert.equal(isNextUp(member, 'app-hacking'), false) // also needs reversing, not started
  assert.equal(isNextUp(member, 'sql'), false) // no prerequisite any more
  assert.equal(isNextUp(member, 'web'), false) // already finished
  assert.equal(isNextUp({}, 'web-hacking'), false)
  assert.ok(chainOf('reversing').has('c') && chainOf('reversing').has('pwnable') && chainOf('reversing').has('app-hacking'))
  assert.ok(!chainOf('pwnable').has('security'))
})

test('algorithm courses branch after Python without making intermediate a prerequisite for math', () => {
  assert.equal(ROADMAP_TRACKS.find((track) => track.id === 'algorithm')?.title, '알고리즘')
  assert.deepEqual(ROADMAP_EDGES.filter(([, to]) => to === 'algo-math').map(([from]) => from), ['algo-basics'])
  assert.equal(edges.find((edge) => edge.key === 'python>algo-basics')?.cross, true)
})

test('advanced courses retain both prerequisites where their chapters build across subjects', () => {
  assert.deepEqual(ROADMAP_EDGES.filter(([, to]) => to === 'cpp-modern').map(([from]) => from), ['cpp', 'c-intermediate'])
  assert.deepEqual(ROADMAP_EDGES.filter(([, to]) => to === 'linux-systems').map(([from]) => from), ['c-intermediate', 'linux-basics'])
  assert.equal(edges.find((edge) => edge.key === 'linux-basics>linux-systems')?.cross, true)
})

test('finished and started are judged by chapter counts, not by the rounded percent', () => {
  const nearly = { security: all('security').slice(0, -1) } // 12 of 13 chapters
  assert.equal(percentOf(nearly, 'security'), 92)
  assert.equal(isFinished(nearly, 'security'), false)
  const c = courses.c.chapters.length
  assert.ok(c >= 11)
  const almost = { c: all('c').slice(0, c - 1) }
  assert.ok(percentOf(almost, 'c') < 100) // never shows 100 until every chapter is done
  assert.equal(isNextUp({ security: all('security').slice(0, -1) }, 'web-hacking'), false)
})

test('a line is walked only when its source is finished and its target started', () => {
  const member = { security: all('security'), 'web-hacking': all('web-hacking').slice(0, 1) }
  assert.equal(isWalked(member, 'security', 'web-hacking'), true)
  assert.equal(isWalked(member, 'security', 'forensics'), false) // target not started
  assert.equal(isWalked({ security: all('security').slice(0, 5), 'web-hacking': all('web-hacking').slice(0, 1) }, 'security', 'web-hacking'), false) // source not finished
  assert.equal(isWalked(null, 'security', 'web-hacking'), false)
})

test('overall progress is the exact share of all chapters, and 100 only when everything is done', () => {
  const total = courseIds.reduce((n, id) => n + courses[id].chapters.length, 0)
  const web = { web: all('web') }
  assert.deepEqual(overallCounts(web), { done: courses.web.chapters.length, total })
  assert.equal(overallPercent(web), Math.round((courses.web.chapters.length / total) * 100))
  assert.equal(overallPercent({ web: all('web'), web2: ['x'] }), overallPercent(web)) // unknown course ids are ignored
  const everything = Object.fromEntries(courseIds.map((id) => [id, all(id)]))
  assert.equal(overallPercent(everything), 100)
  const missingOne = { ...everything, git: all('git').slice(1) }
  assert.equal(overallPercent(missingOne), 99)
})

test('retired, repeated and malformed progress rows are handled', () => {
  const progress = sanitizeProgress([
    { courseId: 'web', chapters: ['start', 'start', 'html', 'long-gone-chapter', 42] },
    { courseId: 'not-a-course', chapters: ['x'] },
    { courseId: 'git', chapters: 'nope' },
    null,
    'row',
  ])
  assert.deepEqual(Object.keys(progress), ['web'])
  assert.equal(overallCounts(progress).done, 2) // start + html; the retired id and the repeat are not counted
  for (const bad of [null, undefined, {}, 'x', 7, { rows: [] }]) assert.equal(sanitizeProgress(bad), null)
  assert.deepEqual(sanitizeProgress([]), {})
})

test('the open chapter is the first one not done', () => {
  assert.equal(firstOpenChapter({ web: ['start', 'html'] }, 'web').id, 'css')
  assert.equal(firstOpenChapter({ web: all('web') }, 'web'), undefined)
  assert.equal(firstOpenChapter(null, 'web').id, 'start')
})
