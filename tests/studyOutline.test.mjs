import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { OUTLINE_PATH, renderOutline } from '../scripts/gen-study-outline.mjs'
import { studyQuickItems } from '../src/data/studyQuickItems.ts'
import { searchQuickItems } from '../src/utils/quickSearch.ts'

// Quick search reads this file instead of the lessons. After editing a table of contents run
// `node --import tsx scripts/gen-study-outline.mjs`.
assert.equal(readFileSync(OUTLINE_PATH, 'utf8'), renderOutline(), 'studyOutline.ts is stale: run node --import tsx scripts/gen-study-outline.mjs')

const first = (query) => searchQuickItems(studyQuickItems, query).flatMap((group) => group.items)
const ids = (query) => first(query).map((item) => item.id)

assert.ok(ids('python').includes('study:python'), 'python finds the Python track')
assert.equal(first('python')[0].path, '/study/python')
assert.ok(first('포인터').some((item) => item.path.startsWith('/study/c#')), 'pointer finds a C chapter anchor')
assert.ok(first('아두이노').some((item) => item.path === '/study/arduino'), 'arduino finds its track')
assert.ok(first('신호등').some((item) => item.path === '/lab/#mission=traffic-light'), 'a mission is found by its title')
assert.ok(first('회로').some((item) => item.path === '/study/arduino#basics'), 'circuit finds the Arduino chapter')

assert.ok(first('정보처리기사').some((item) => item.path === '/study/certifications/engineer'), 'a certification track is found by name')
assert.ok(first('CTF 웹').some((item) => item.path === '/study/ctf?category=WEB'), 'a CTF category opens the filtered room')
assert.ok(first('스테가').some((item) => item.path === '/study/ctf?category=STEGO'))
for (const path of ['/study/algorithms/battles', '/study/algorithms/tournaments', '/study/algorithms/problem-sets']) assert.ok(studyQuickItems.some((item) => item.path === path), `${path} is searchable`)
assert.equal(new Set(studyQuickItems.map((item) => item.id)).size, studyQuickItems.length, 'quick item ids are unique')

// Every chapter link points at an anchor that exists in the lesson markup.
for (const item of studyQuickItems) {
  const match = item.path.match(/^\/study\/([a-z]+)#(.+)$/)
  if (!match) continue
  assert.ok(readFileSync(new URL(`../backend/src/main/resources/study-lessons/${match[1]}.html`, import.meta.url), 'utf8').includes(`id="${match[2]}"`), `${item.path} has no anchor`)
}
console.log('study outline ok')
