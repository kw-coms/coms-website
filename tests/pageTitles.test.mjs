import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { SITE_TITLE, documentTitleFor, routeLabel } from '../src/routes/pageTitles.ts'

// The home page keeps the full site title that index.html ships with.
assert.equal(documentTitleFor('/'), SITE_TITLE)
assert.equal(routeLabel('/'), '')

// Every other route gets its own label so tabs and history entries are distinguishable.
assert.equal(documentTitleFor('/notices'), "공지사항 | KW COM's")
assert.equal(documentTitleFor('/notices/'), "공지사항 | KW COM's", 'a trailing slash resolves to the same route')
assert.equal(documentTitleFor('/community'), "커뮤니티 | KW COM's")
assert.equal(documentTitleFor('/community/bookmarks'), "내 스크랩 | KW COM's", 'specific community routes win over the :id pattern')
assert.equal(documentTitleFor('/community/members/2026123456'), "회원 프로필 | KW COM's")
assert.equal(documentTitleFor('/resources/12'), "자료실 | KW COM's")
assert.equal(documentTitleFor('/login'), "로그인 | KW COM's")
assert.equal(documentTitleFor('/records'), "수상 기록 | KW COM's")
assert.equal(documentTitleFor('/cohorts'), "기수 아카이브 | KW COM's")
assert.equal(documentTitleFor('/cohorts/60'), "기수 아카이브 | KW COM's")
assert.equal(documentTitleFor('/apps/7', '두 사람이 만든 앱'), "두 사람이 만든 앱 | 작품 | KW COM's")
assert.equal(documentTitleFor('/hackathon', '해커톤 아카이브'), "해커톤 아카이브 | KW COM's")
for (const path of ['/notices', '/apps/7', '/hackathon', '/study/web']) {
  const base = documentTitleFor(path)
  assert.equal(documentTitleFor(path, base), base, 'an already formatted title has one suffix')
  const titled = documentTitleFor(path, '세부 제목')
  assert.equal(documentTitleFor(path, titled), titled, 'formatting an item title is idempotent')
}

// An opened item's own title leads, so the tab says what is being read.
assert.equal(documentTitleFor('/notices/3', '  정기 총회   안내 '), "정기 총회 안내 | 공지사항 | KW COM's")
assert.equal(documentTitleFor('/community/9', ''), "커뮤니티 | KW COM's", 'a blank detail falls back to the section title')
const long = documentTitleFor('/community/9', '가'.repeat(200))
assert.ok(long.length < 90, 'very long item titles are clamped')
assert.ok(long.startsWith('가'.repeat(59) + '…'))

// Study pages are titled from the registry; an unknown study id is a 404.
assert.equal(documentTitleFor('/study'), "스터디 | KW COM's")
assert.equal(documentTitleFor('/study/web'), "웹 기초 | KW COM's")
assert.equal(documentTitleFor('/study/groups'), "스터디 모임 | KW COM's")
assert.equal(documentTitleFor('/study/groups/42'), "스터디 모임 | KW COM's")
assert.ok(appStudyRouteOrder(), 'group routes precede the static course parameter route')
assert.equal(routeLabel('/study/nope'), null)

function appStudyRouteOrder() {
  const source = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
  const course = source.indexOf('path="/study/:id"')
  return source.indexOf('path="/study/groups"') < course && source.indexOf('path="/study/groups/:groupId"') < course
}

// Unknown paths render the 404 page; the title must say so and ignore any stale detail.
assert.equal(routeLabel('/nope'), null)
assert.equal(documentTitleFor('/nope', '남은 제목'), "페이지를 찾을 수 없음 | KW COM's")
assert.equal(routeLabel('/community/1/extra'), null, 'deeper paths than the router matches are not labelled')

// Drift guard: every concrete route declared in App.tsx must have a label.
const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
const paths = [...app.matchAll(/<Route path="([^"*]+)"/g)].map((match) => match[1])
assert.ok(paths.length >= 20, 'expected to read the route table from App.tsx')
for (const path of paths) {
  // /study/:id is labelled from the study registry, so the sample needs a real id.
  const sample = path.replace('/study/:id', '/study/web').replace(/\/:[A-Za-z]+\?/g, '').replace(/:[A-Za-z]+/g, '1')
  assert.notEqual(routeLabel(sample), null, `route ${path} needs a document title in src/routes/pageTitles.ts`)
}

assert.equal(routeLabel('/study/algorithms/1100/submit'), '문제 1100번')
assert.equal(routeLabel('/study/algorithms/1100/status'), '문제 1100번')
assert.equal(routeLabel('/study/algorithms/status'), '내 제출 현황')
assert.equal(routeLabel('/study/algorithms/1100/other'), null)

console.log('page titles contract passed')
