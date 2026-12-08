import assert from 'node:assert/strict'
import { test } from 'node:test'
import { STUDIES } from '../src/pages/study/studies.ts'
import { ROADMAP_EDGES, ROADMAP_TRACKS } from '../src/pages/study/roadmap/roadmapData.ts'
import { chainOf, courseIds, courses, edges, isNextUp, overallPercent, percentOf, pos, sizeOf, tracks } from '../src/pages/study/roadmap/roadmapModel.ts'

test('every study course sits on exactly one track, and only study courses are on the map', () => {
  const placed = ROADMAP_TRACKS.flatMap((track) => track.courses)
  assert.deepEqual([...placed].sort(), STUDIES.map((study) => study.id).sort())
  assert.equal(new Set(placed).size, placed.length)
  for (const id of courseIds) assert.ok(courses[id].chapters.length > 0, `${id} has chapters`)
})

test('every recommended-order edge joins two known courses, without repeats or cycles', () => {
  const known = new Set(courseIds)
  const seen = new Set()
  for (const [from, to, why] of ROADMAP_EDGES) {
    assert.ok(known.has(from) && known.has(to), `${from} > ${to}`)
    assert.notEqual(from, to)
    assert.ok(why.trim(), `${from} > ${to} has a reason`)
    assert.ok(!seen.has(`${from}>${to}`), `${from} > ${to} repeated`)
    seen.add(`${from}>${to}`)
  }
  for (const id of courseIds) assert.ok(!chainUp(id).has(id), `${id} is its own ancestor`)
  function chainUp(id) {
    const up = new Set()
    const walk = (c) => ROADMAP_EDGES.filter((e) => e[1] === c).forEach((e) => { if (!up.has(e[0])) { up.add(e[0]); walk(e[0]) } })
    walk(id)
    return up
  }
})

test('course and track boxes never overlap and every edge has a drawable path', () => {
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
  for (const edge of edges) assert.match(edge.d, /^M-?\d/, edge.key)
})

test('a guest sees no progress and no recommendation', () => {
  assert.equal(overallPercent(null), 0)
  for (const id of courseIds) { assert.equal(percentOf(null, id), 0); assert.equal(isNextUp(null, id), false) }
})

test('next up means not started, has prerequisites, and every prerequisite is finished', () => {
  const all = (id) => courses[id].chapters.map((chapter) => chapter.id)
  const member = { web: all('web'), python: all('python').slice(0, 3), security: all('security') }
  assert.equal(percentOf(member, 'web'), 100)
  assert.equal(isNextUp(member, 'app'), true) // web is done
  assert.equal(isNextUp(member, 'web-hacking'), true) // needs web and security, both done
  assert.equal(isNextUp(member, 'app-hacking'), false) // needs app too, not started
  assert.equal(isNextUp(member, 'sql'), false) // python is only partly done
  assert.equal(isNextUp(member, 'web'), false) // already finished
  assert.equal(isNextUp({}, 'app'), false)
  assert.ok(overallPercent(member) > 0)
  assert.ok(chainOf('pwnable').has('c') && chainOf('pwnable').has('reversing'))
})
