import assert from 'node:assert/strict'
import { test } from 'node:test'
import { STUDIES } from '../src/pages/study/studies.ts'
import { ROADMAP_EDGES, ROADMAP_TRACKS } from '../src/pages/study/roadmap/roadmapData.ts'
import { PATH_LIST, PATHS, TIER_LABELS, UNITS, orderedCourses } from '../src/pages/study/units.ts'
import { doneCounts, formatMinutes, lectureCount, nextItem, quizItems, pathTotals, quizCount, unitCounts, unitPercent, weightedRating } from '../src/pages/study/unitModel.ts'

test('every course has complete unit metadata and every track has path metadata', () => {
  assert.deepEqual(Object.keys(UNITS).sort(), STUDIES.map((s) => s.id).sort())
  for (const [id, u] of Object.entries(UNITS)) {
    assert.ok(u.summary.length > 10, `${id} summary`)
    assert.ok(u.keywords.length >= 3 && u.keywords.length <= 5, `${id} keywords`)
    assert.ok(u.outcomes.length >= 4 && u.outcomes.length <= 6, `${id} outcomes`)
    assert.ok(u.audience.length >= 2 && u.audience.length <= 3, `${id} audience`)
    assert.ok(u.prerequisites.length >= 1 && u.prerequisites.length <= 3, `${id} prerequisites`)
    assert.ok(Number.isInteger(u.tier) && u.tier >= 0 && u.tier < TIER_LABELS.length, `${id} tier`)
    assert.ok(u.minutes >= 30, `${id} minutes`)
  }
  for (const track of ROADMAP_TRACKS) assert.ok(PATHS[track.id]?.summary.length > 10, `${track.id} path`)
})

test('a path lists the units of its track exactly once, each after the units the roadmap says to take first', () => {
  for (const path of PATH_LIST) {
    const track = ROADMAP_TRACKS.find((t) => t.id === path.id)
    assert.deepEqual([...path.courses].sort(), [...track.courses].sort())
    for (const [from, to] of ROADMAP_EDGES) if (path.courses.includes(from) && path.courses.includes(to)) assert.ok(path.courses.indexOf(from) < path.courses.indexOf(to), `${from} before ${to}`)
  }
  // A unit waits only for units of its own track that are still ahead; otherwise the lower tier goes first.
  assert.deepEqual(orderedCourses(['pwnable', 'reversing', 'security']), ['security', 'reversing', 'pwnable'])
  assert.deepEqual(orderedCourses(['c', 'web', 'python']), ['web', 'python', 'c'])
})

test('unit progress counts lectures and quizzes the course still offers, reaches 100 only when all are done', () => {
  const all = { chapters: ['start', 'read', 'join', 'practice', 'analysis', 'integrity'], practices: [] }
  assert.equal(lectureCount('sql'), 6)
  assert.equal(unitPercent('sql', null), 0)
  assert.equal(unitPercent('sql', { chapters: ['start'], practices: [] }) > 0, true)
  const quizzes = quizCount('sql')
  assert.ok(quizzes > 0)
  assert.equal(unitPercent('sql', all), Math.round((6 / (6 + quizzes)) * 100), 'lectures alone leave the quizzes open')
  const questionIds = quizItems('sql').map((q) => q.id)
  assert.equal(unitPercent('sql', { chapters: all.chapters, practices: questionIds }), 100)
  assert.equal(doneCounts('sql', { chapters: ['start', 'start', 'retired'], practices: ['sql-gone'] }).lectures, 1)
  assert.equal(doneCounts('sql', { chapters: ['start'], practices: ['sql-gone'] }).quizzes, 0)
  assert.equal(unitPercent('web', { chapters: ['start', 'html', 'css', 'js', 'project', 'next'], practices: [] }), 100)
})

test('the next item is the first open lecture, then quizzes, then nothing', () => {
  assert.deepEqual(nextItem('web', { chapters: ['start'], practices: [] }), { kind: 'lecture', title: '1. HTML — 뼈대', to: '/study/web#html' })
  assert.equal(nextItem('web', { chapters: ['start', 'html', 'css', 'js', 'project', 'next'], practices: [] }), null)
  assert.equal(nextItem('sql', { chapters: ['start', 'read', 'join', 'practice', 'analysis', 'integrity'], practices: [] }).kind, 'quiz')
})

test('SQL intermediate progress counts query and choice exercises in lesson order', () => {
  const course = 'sql-intermediate'
  const items = quizItems(course)
  const chapters = [...new Set(items.map(({ chapter }) => chapter))]
  assert.equal(items.length, 35)
  assert.deepEqual(chapters, ['subq', 'joins2', 'sets', 'winmore', 'recurse', 'design', 'plan', 'report'])
  const done = { chapters, practices: ['sql-intermediate-above-avg', 'sql-intermediate-subq-corr-plan'] }
  assert.equal(doneCounts(course, done).quizzes, 2)
  assert.match(nextItem(course, done).title, /서브쿼리와 CTE/)
  assert.equal(unitPercent(course, { chapters, practices: items.map(({ id }) => id) }), 100)
})

test('path rating is the average of its units weighted by rating counts', () => {
  assert.deepEqual(weightedRating([{ average: 8, count: 3 }, { average: 5, count: 1 }]), { average: 7.3, count: 4 })
  assert.deepEqual(weightedRating([{ average: null, count: 0 }, { average: 9, count: 2 }]), { average: 9, count: 2 })
  assert.deepEqual(weightedRating([{ average: null, count: 0 }]), { average: null, count: 0 })
  assert.deepEqual(weightedRating([]), { average: null, count: 0 })
})

test('path totals add the units and the time reads in hours and minutes', () => {
  const t = pathTotals(['web', 'sql'], [])
  assert.equal(t.lectures, lectureCount('web') + lectureCount('sql'))
  assert.equal(t.minutes, UNITS.web.minutes + UNITS.sql.minutes)
  assert.equal(unitCounts('misc', 3).problems, 3)
  // Shared core problems appear in C, Java and Python but count once in a path.
  const apart = ['c', 'java', 'python'].reduce((n, id) => n + unitCounts(id).problems, 0)
  assert.ok(pathTotals(['c', 'java', 'python'], []).problems < apart)
  assert.equal(formatMinutes(150), '약 2시간 30분')
  assert.equal(formatMinutes(120), '약 2시간')
  assert.equal(formatMinutes(45), '약 45분')
})
