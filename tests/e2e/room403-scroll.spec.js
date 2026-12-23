import { expect, test } from '@playwright/test'
import { expectLiteHome, forceLite, mockOptionalApis, trackPageErrors } from './visualSupport.js'
import { STUDIES } from '../../src/pages/study/studies.ts'
import { studyOutline } from '../../src/pages/study/studyOutline.ts'
import { ROADMAP_EDGES, ROADMAP_TRACKS } from '../../src/pages/study/roadmap/roadmapData.ts'

// The scroll home of the 403호 theme (room403 + home layout "scenes"): the club room walked through by scrolling, a code judge
// that really runs in the browser on the lit workstation, and everything readable without motion.
// Shape of the live guest response: a term and a status per item, no calendar date.
const TIMELINE = [
  { id: 11, title: '종강총회 · 에버랜드', kind: 'ACTIVITY', categoryName: '행사', kindLabel: '행사', resolvedStatus: 'PLANNED', dateLabel: '2026 2학기', timelineTerm: '2026 2학기' },
  { id: 9, title: '아두이노 · 알고리즘 스터디', kind: 'ACTIVITY', categoryName: '스터디', kindLabel: '스터디', resolvedStatus: 'LIVE', dateLabel: '2026 2학기', timelineTerm: '2026 2학기' },
  { id: 10, title: '팀 프로젝트', kind: 'ACTIVITY', categoryName: '프로젝트', kindLabel: '프로젝트', resolvedStatus: 'LIVE', dateLabel: '2026 2학기', timelineTerm: '2026 2학기' },
  { id: 8, title: '해커톤 결과 · 시상 공지', kind: 'ACTIVITY', categoryName: '성과', kindLabel: '해커톤', resolvedStatus: 'DONE', dateLabel: '평가 완료 후', timelineTerm: '2026 2학기' },
]
const project = (id, category, description) => ({ id, category, categoryName: category === 'WEBSITE' ? '웹사이트' : '게임', title: `프로젝트 ${id}`, description, eyebrow: 'Tool', madeBy: '최준혁', linkUrl: `https://example.com/p${id}`, displayUrl: `example.com/p${id}`, images: [] })
const PROJECTS = [project(1, 'WEBSITE', '짧은 설명'), project(2, 'WEBSITE', '둘 중 하나를 고르며 개발 언어, 야식, 밈, 세미나 주제의 최종 우승자를 뽑는 COMS 미니게임입니다. 설명이 훨씬 길어서 줄이 여러 개로 나뉩니다.'), project(3, 'GAME', '중간 길이의 설명 문장입니다.')]

const CTF = [
  { id: 'a', number: 1, title: 'A', category: 'WEB', difficulty: 'BEGINNER', points: 100, summary: '', solvedCount: 0, tier: 1 },
  { id: 'b', number: 2, title: 'B', category: 'WEB', difficulty: 'BEGINNER', points: 100, summary: '', solvedCount: 0, tier: 1 },
  { id: 'c', number: 3, title: 'C', category: 'CRYPTO', difficulty: 'BEGINNER', points: 100, summary: '', solvedCount: 0, tier: 1 },
  { id: 'd', number: 4, title: 'D', category: 'STEGO', difficulty: 'BEGINNER', points: 100, summary: '', solvedCount: 0, tier: 1 },
  { id: 'e', number: 5, title: 'E', category: 'STEGO', difficulty: 'BEGINNER', points: 100, summary: '', solvedCount: 0, tier: 1 },
]

const setup = async (page, { layout = 'scenes', theme = 'dark' } = {}) => {
  await page.addInitScript(([l, t]) => {
    try {
      localStorage.setItem('kwcoms-appearance-theme:v1', 'room403')
      localStorage.setItem('kwcoms-home-layout:v1', l)
      localStorage.setItem('kwcoms-theme-mode:v2', t)
      localStorage.setItem('kwcoms-intro-style:v1', 'off')
      sessionStorage.setItem('coms.intro.played:v1', '1')
    } catch { /* sandboxed judge frame has no storage */ }
  }, [layout, theme])
  await mockOptionalApis(page)
  await page.route('**/api/site-settings', (route) => route.fulfill({ json: {} }))
  await page.route('**/api/club-activities/timeline', (route) => route.fulfill({ json: TIMELINE }))
  await page.route('**/api/club-projects', (route) => route.fulfill({ json: PROJECTS }))
  await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: CTF }))
}

test.use({ serviceWorkers: 'block' })

// Text as a screen reader gets it: counted numbers repeat their value in a hidden sizer and a visible counter, so drop aria-hidden parts.
const spoken = (locator) => locator.evaluate((el) => { const walk = (n) => (n.nodeType === 3 ? n.textContent : n.nodeType === 1 && n.getAttribute('aria-hidden') !== 'true' ? [...n.childNodes].map(walk).join('') : ''); return walk(el) })


// The camera's transform as numbers: [scale, x, y].
const camOf = (page) => page.evaluate(() => { const m = new DOMMatrix(getComputedStyle(document.querySelector('.rm-cam--front')).transform); return [m.a, m.e, m.f] })
// Wait until the camera has stopped (two reads a moment apart agree).
const rest = async (page) => {
  let prev = ''
  await expect.poll(async () => { const now = JSON.stringify(await camOf(page)); const same = now === prev; prev = now; return same }, { timeout: 15000, intervals: [300] }).toBe(true)
}
// True when the two elements' boxes do not intersect.
const apart = (page, a, b) => page.evaluate(([x, y]) => { const p = document.querySelector(x).getBoundingClientRect(); const q = document.querySelector(y).getBoundingClientRect(); return p.right <= q.left || q.right <= p.left || p.bottom <= q.top || q.bottom <= p.top }, [a, b])
const goStation = async (page, n) => {
  await page.locator(`.rm-map a[aria-label^="${n}."]`).dispatchEvent('click')
  await rest(page)
}

test('room403 + scenes renders its own scroll home on a camera stage; compact keeps the compact one', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.rm-scroll h1')).toBeVisible()
  await expect(page.locator('.cine-root')).toHaveCount(0)
  await expect(page.locator('.rm-scroll')).toHaveAttribute('data-stage', 'on')
  // One room: the drawing is decorative, the real content lives in the same world as a second layer, in reading order.
  await expect(page.locator('.rm-cam[aria-hidden="true"] svg')).toHaveCount(1)
  const order = await page.locator('.rm-cam--front > [data-st]').evaluateAll((els) => els.map((el) => el.id))
  expect(order).toEqual(['rm-door', 'rm-now', 'rm-term', 'rm-works', 'rm-try', 'rm-learn', 'rm-join'])
  await expect(page.locator('.rm-cam--front section[aria-labelledby]')).toHaveCount(6)
  const compact = await page.context().newPage()
  await setup(compact, { layout: 'compact' })
  await compact.goto('/')
  await expect(compact.locator('.rm-scroll')).toHaveCount(0)
})

test('the intro line and both buttons are on screen from the first frame', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/', { waitUntil: 'commit' })
  await expect(page.locator('.rm-scroll')).toHaveAttribute('data-motion', 'on')
  const first = await page.evaluate(() => [...document.querySelectorAll('.rm-st--door h1 .rm-hline, .rm-st--door .rm-actions')].map((el) => [getComputedStyle(el).animationName, getComputedStyle(el).opacity, getComputedStyle(el).clipPath]))
  expect(first.length).toBeGreaterThan(1)
  for (const [name, opacity, clip] of first) { expect(name).toBe('none'); expect(opacity).toBe('1'); expect(clip).toBe('none') }
  for (const name of ['지원하기', '활동 둘러보기']) await expect(page.getByRole('link', { name: new RegExp(name === '지원하기' ? '지원하기|모집 알림 받기' : name) }).first()).toBeInViewport({ ratio: 0.98 })
  await expect(page.locator('.rm-st--door h1')).toBeInViewport({ ratio: 0.98 })
})

test('scrolling moves a camera through the room: sideways, with scale changes, reversibly; the plan follows and jumps', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.rm-scroll')).toHaveAttribute('data-motion', 'on')
  await rest(page)
  const [s0, x0] = await camOf(page)
  const seen = []
  for (const n of [1, 2, 3, 4, 5, 6]) {
    await goStation(page, n)
    await expect(page.locator('.rm-map a[aria-current]')).toHaveAttribute('aria-label', new RegExp(`^${n}\\.`))
    seen.push(await camOf(page))
    // Each station's own heading (the judge's monitor on the way) is whole on screen where the camera rests.
    if (n === 4) await expect(page.locator('.rm-monitor__bezel')).toBeInViewport({ ratio: 0.95 })
    else await expect(page.locator(`.rm-cam--front [data-st="${n}"] h2`)).toBeInViewport({ ratio: 0.98 })
  }
  // Sideways travel: the view's centre moves right along the room at every stop. Scale changes: the push-in on the monitor is larger than the opening view.
  const centre = ([scale, x]) => (720 - x) / scale
  for (let i = 1; i < seen.length; i++) expect(centre(seen[i]), `centre at stop ${i + 1}`).toBeGreaterThan(centre(seen[i - 1]))
  expect(seen[3][0]).toBeGreaterThan(s0 * 1.25)
  expect(seen[0][0]).not.toBeCloseTo(seen[2][0], 2)
  // Midway between two stops the view pulls back (scale dips under both ends).
  await page.evaluate(() => { const t = document.querySelector('.rm-track'); scrollTo(0, t.getBoundingClientRect().top + scrollY + innerHeight * 2.2) })
  await rest(page)
  const mid = await camOf(page)
  expect(mid[0]).toBeLessThan(Math.min(seen[0][0], seen[1][0]))
  // Back to the door: the first view again, reversibly.
  await page.locator('.rm-map__door').dispatchEvent('click')
  await rest(page)
  const [s1, x1] = await camOf(page)
  expect(s1).toBeCloseTo(s0, 2)
  expect(x1).toBeCloseTo(x0, 0)
})

test('a thing in the room leads to its station, and keyboard focus brings the view there', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.rm-scroll')).toHaveAttribute('data-motion', 'on')
  await page.locator('.rm-go[data-go="rm-learn"] .rm-hit').dispatchEvent('click')
  await expect(page.locator('.rm-scroll')).toHaveAttribute('data-station', 'rm-learn')
  await rest(page)
  await expect(page.locator('#rm-learn h2')).toBeInViewport({ ratio: 0.98 })
  await page.locator('.rm-go[data-go="rm-term"] .rm-hit').dispatchEvent('click')
  await expect(page.locator('.rm-scroll')).toHaveAttribute('data-station', 'rm-term')
  await rest(page)
  // Focus moves into a station that is off screen: the camera comes to it.
  await page.locator('#rm-works a[href="/apps"]').focus()
  await expect(page.locator('.rm-scroll')).toHaveAttribute('data-station', 'rm-works')
  await rest(page)
  await expect(page.locator('#rm-works h2')).toBeInViewport({ ratio: 0.98 })
  await expect(page.locator('#rm-works a[href="/apps"]')).toBeInViewport({ ratio: 0.98 })
})

test('the stage is pinned for the whole route and lets go at the end; no sideways overflow', async ({ page }) => {
  await setup(page)
  // 1200 is the narrowest screen with the camera stage; just below it the stations stack.
  await page.setViewportSize({ width: 1199, height: 800 })
  await page.goto('/')
  await expect(page.locator('.rm-scroll h1')).toBeVisible()
  await expect(page.locator('.rm-stage')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  await page.setViewportSize({ width: 1200, height: 800 })
  await expect(page.locator('.rm-scroll')).toHaveAttribute('data-stage', 'on')
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  await page.evaluate(() => scrollTo(0, document.querySelector('.rm-track').getBoundingClientRect().top + scrollY + innerHeight * 4))
  await expect.poll(() => page.locator('.rm-stage').evaluate((el) => Math.round(el.getBoundingClientRect().top))).toBe(0)
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
  await expect.poll(() => page.locator('.rm-stage').evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight)).toBe(true)
  await expect(page.locator('footer').first()).toBeInViewport()
})

test('no sideways overflow at 390 and 1100, and nothing is hidden or pinned under reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await setup(page)
  for (const width of [390, 1100]) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/')
    await expect(page.locator('.rm-scroll h1')).toBeVisible()
    await expect(page.locator('.rm-scroll')).not.toHaveAttribute('data-motion', 'on')
    await expect(page.locator('.rm-stage')).toHaveCount(0)
    await expect(page.locator('.rm-cam')).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `overflow at ${width}`).toBe(0)
    if (width === 390) await expect(page.locator('.rm-judge[data-compact] a[href^="/study/algorithms"]').first()).toBeAttached()
  }
  await expect(page.locator('#rm-term .rm-rows > li')).toHaveCount(TIMELINE.length)
  for (const name of ['지금', '이번 학기', '부원 작품', '직접 풀어 보기', '배울 것', '함께하려면']) await expect(page.getByRole('heading', { level: 2, name })).toBeAttached()
  // Each station has its own piece of the drawing as a decorative header.
  await expect(page.locator('.rm-banner[aria-hidden="true"]')).toHaveCount(7)
})

test('the judge on the workstation loads on approach, waits for the visitor, then really judges', async ({ page }) => {
  await setup(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.rm-scroll h1')).toBeVisible()
  await page.locator('#rm-try').scrollIntoViewIfNeeded()
  const editor = page.getByRole('textbox', { name: /JavaScript 코드 편집기/ })
  await expect(editor).toBeVisible()
  await expect(page.locator('.rm-judge__frame')).toHaveCount(0)
  await page.getByRole('button', { name: /^제출/ }).click()
  await expect(page.locator('.rm-judge__verdict[data-v="ac"]')).toBeVisible({ timeout: 20000 })
  await expect(page.locator('.rm-case[data-c="ok"]')).toHaveCount(10)
  const code = await editor.inputValue()
  await editor.fill(code.replace('tails[mid] < x', 'tails[mid] <= x'))
  await editor.press('ControlOrMeta+Enter')
  await expect(page.locator('.rm-judge__verdict[data-v="wa"]')).toBeVisible({ timeout: 20000 })
})

test('on the stage the judge fills the view at a readable size and runs itself once per visit', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.rm-scroll')).toHaveAttribute('data-motion', 'on')
  await goStation(page, 4)
  const box = await page.locator('.rm-monitor__bezel').boundingBox()
  expect(box.width).toBeGreaterThan(1440 * 0.7)
  expect(box.height).toBeGreaterThan(900 * 0.6)
  const editor = page.getByRole('textbox', { name: /JavaScript 코드 편집기/ })
  await expect(editor).toBeVisible()
  expect(await editor.evaluate((el) => parseFloat(getComputedStyle(el).fontSize) * el.getBoundingClientRect().width / el.offsetWidth)).toBeGreaterThan(16)
  await expect(page.locator('.rm-judge__verdict[data-v="ac"]')).toBeVisible({ timeout: 30000 })
})

test('every station shows real data: rows, works, the roadmap order and the figures', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.rm-scroll h1')).toBeVisible()
  const rows = page.locator('#rm-term .rm-rows > li')
  await expect(rows).toHaveCount(TIMELINE.length)
  for (const text of await rows.allInnerTexts()) expect(text, 'row text').toMatch(/진행 중|예정|마침/)
  await expect(page.locator('#rm-term .rm-rows a[href="/activities"]')).toHaveCount(TIMELINE.length)
  await expect(page.locator('#rm-now .rm-pin').first()).toContainText(TIMELINE[1].title)
  await expect(page.locator('#rm-works .rm-card')).toHaveCount(PROJECTS.length)
  await expect(page.locator('#rm-learn .rm-gl')).toHaveCount(ROADMAP_TRACKS.length)
  await expect(page.locator('#rm-learn .rm-gl').getByText('알고리즘', { exact: true })).toBeVisible()
  await expect(page.locator('#rm-learn .rm-edge')).toHaveCount(ROADMAP_EDGES.length)
  await expect(page.locator('#rm-learn .rm-tracks a')).toHaveCount(STUDIES.length)
  const ctf = page.locator('.rm-figures li', { hasText: 'CTF 문제' })
  expect((await spoken(ctf.locator('.rm-figures__n'))).replace(/,/g, '')).toBe(String(CTF.length))
  expect(await spoken(page.locator('.rm-readout'))).toContain(`1969년 · ${new Date().getFullYear() - 1969}주년`)
  expect(STUDIES.length).toBeGreaterThan(0)
  expect(studyOutline).toBeTruthy()
})

test('a guest without CTF data gets no invented figure', async ({ page }) => {
  await setup(page)
  await page.route('**/api/ctf/challenges', (route) => route.fulfill({ status: 401, json: {} }))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.rm-scroll h1')).toBeVisible()
  await expect(page.locator('.rm-figures li', { hasText: 'CTF 문제' })).toHaveCount(0)
})

test('phone: one column, no camera or plan, two works and a short judge example with a way into the problem', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(page.locator('.rm-scroll h1')).toBeVisible()
  await expect(page.locator('.rm-stage')).toHaveCount(0)
  await expect(page.locator('.rm-map')).toHaveCount(0)
  await expect(page.locator('#rm-works .rm-card')).toHaveCount(2)
  await expect(page.locator('.rm-judge__open').getByRole('link', { name: '문제 열기' })).toBeVisible()
  await expect(page.locator('.rm-case')).toHaveCount(0)
})

// Optional things in the room: each object exists only when the kit has data for it, and is readable where the camera rests.
const OPTIONAL = {
  '**/api/albums': [{ id: 7, title: '봄 MT', description: null, activityId: null, publicAlbum: true, photoCount: 12, coverPhotoId: 71, createdAt: '2026-04-01T00:00:00Z', groupId: null, groupName: null, eventDate: '2026-04-01' }],
  '**/api/records': { records: [{ id: 1, title: '교내 해커톤 대상', category: 'HACKATHON', awardedOn: '2026-05-01', award: '대상', medal: 'GOLD', members: [], status: 'APPROVED' }], stats: { total: 4, thisYear: 1, gold: 1, silver: 0, bronze: 0 } },
  '**/api/cohorts': [{ generation: '19기', year: 2019, members: 8, projects: 1, studyGroups: 0, events: null, awards: 0, hasCover: false, coverRev: null, summary: null }, { generation: '60기', year: 2026, members: 20, projects: 2, studyGroups: 1, events: 3, awards: 1, hasCover: false, coverRev: null, summary: null }],
  '**/api/hackathon/events': [{ id: 3, title: '2026 가을 해커톤', year: 2026, semester: 2, open: true, allowGuestReviews: false, startsAt: null, endsAt: null, status: 'IN_PROGRESS', resultsPublished: false, theme: 'x', projectCount: 2 }],
  '**/api/sponsors': [{ id: 1, name: '골드', color: null, description: null, sortOrder: 0, sponsors: [{ id: 9, name: 'ACME 후원', tierId: 1, logoUrl: null, linkUrl: 'https://acme.example', description: null, sinceDate: null, untilDate: null, anonymous: false }] }],
  '**/api/notices': [{ id: 5, title: '정기 모임 안내', createdAt: '2026-12-01T09:00:00' }, { id: 4, title: '동아리방 청소', createdAt: '2026-11-20T09:00:00' }],
}

test('optional blocks become objects in the room, each readable at the stop where it hangs', async ({ page }) => {
  await setup(page)
  for (const [url, json] of Object.entries(OPTIONAL)) await page.route(url, (route) => route.fulfill({ json }))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.rm-scroll')).toHaveAttribute('data-stage', 'on')
  // Door: the brass plaque with the cohort line and the polaroid string with a real thumbnail.
  const plaque = page.locator('.rm-thing--plaque')
  await expect(plaque).toContainText('1969 창립')
  await expect(plaque).toContainText('19기–60기')
  await expect(plaque).toContainText('2개 기수')
  await expect(plaque).toContainText('부원 28명')
  await expect(plaque).toBeInViewport({ ratio: 0.98 })
  await expect(page.locator('.rm-thing--string a[href="/albums/7"] img')).toHaveAttribute('src', /71/)
  await expect(page.locator('.rm-thing--string a[href="/albums/7"]')).toBeInViewport({ ratio: 0.98 })
  // Whiteboard: the hackathon poster and the extra pinned notes.
  await goStation(page, 1)
  await expect(page.locator('.rm-thing--poster')).toContainText('2026 가을 해커톤')
  await expect(page.locator('.rm-thing--poster')).toContainText('진행 중')
  await expect(page.locator('.rm-thing--poster')).toBeInViewport({ ratio: 0.9 })
  await expect(page.locator('.rm-thing--notes a[href="/notices/5"]')).toContainText('정기 모임 안내')
  await expect(page.locator('.rm-thing--notes')).toBeInViewport({ ratio: 0.98 })
  expect(await apart(page, '.rm-thing--notes', '.rm-map')).toBe(true)
  // Exit: the record shelf and the thanks plate.
  await goStation(page, 6)
  await expect(page.locator('.rm-thing--shelf')).toContainText('기록 4건')
  await expect(page.locator('.rm-thing--shelf')).toContainText('교내 해커톤 대상')
  await expect(page.locator('.rm-thing--shelf')).toBeInViewport({ ratio: 0.98 })
  await expect(page.locator('.rm-thing--thanks a[href="https://acme.example"]')).toContainText('ACME 후원')
  await expect(page.locator('.rm-thing--thanks')).toBeInViewport({ ratio: 0.98 })
  expect(await apart(page, '.rm-thing--thanks', '.rm-go[data-go="rm-join"] .rm-hit')).toBe(true)
})

test('with no optional data none of those objects is in the room', async ({ page }) => {
  await setup(page)
  for (const url of Object.keys(OPTIONAL)) await page.route(url, (route) => route.fulfill(url.includes('records') ? { json: { records: [], stats: { total: 0 } } } : url.includes('albums') ? { status: 500, json: {} } : { json: [] }))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.rm-scroll h1')).toBeVisible()
  await expect(page.locator('.rm-thing')).toHaveCount(0)
})

test('on a phone the same objects sit in the single column', async ({ page }) => {
  await setup(page)
  for (const [url, json] of Object.entries(OPTIONAL)) await page.route(url, (route) => route.fulfill({ json }))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(page.locator('.rm-thing--plaque')).toBeVisible()
  await expect(page.locator('.rm-thing--poster')).toBeVisible()
  await expect(page.locator('.rm-thing--shelf')).toBeAttached()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
})

// Lite look (effects off): the page must still be a finished composition at both sizes, with no page error.
for (const [size, view] of [['desktop', { width: 1440, height: 900 }], ['tablet', { width: 800, height: 1000 }], ['phone', { width: 390, height: 844 }]]) {
  test(`lite look keeps every section readable on room403 (${size})`, async ({ page }) => {
    const errors = trackPageErrors(page)
    await setup(page)
    await forceLite(page)
    await page.setViewportSize(view)
    await page.goto('/')
    await expectLiteHome(page)
    const door = await page.locator('.rm-st--door').boundingBox()
    const art = await page.locator('.rm-st--door .rm-banner').boundingBox()
    const h1 = await page.locator('.rm-st--door h1').boundingBox()
    if (size !== 'phone') {
      // The door picture is its own column beside the text: no wide frame with an empty half.
      expect(art.x).toBeGreaterThanOrEqual(h1.x + h1.width - 1)
      expect(art.width).toBeLessThan(door.width * 0.45)
      expect(art.y + art.height).toBeLessThanOrEqual(view.height)
    } else {
      expect(art.width).toBeGreaterThan(300)
    }
    await expect(page.locator('.rm-banner svg text', { hasText: '403호' }).first()).toBeAttached()
    expect(errors).toEqual([])
  })
}

// Reduced motion (full effects mode) takes the same still composition at 700px and wider.
test('reduced motion puts the door picture beside the opening text', async ({ page }) => {
  const errors = trackPageErrors(page)
  await setup(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('data-perf', 'full')
  await expect(page.locator('.rm-scroll')).not.toHaveAttribute('data-stage', 'on')
  const art = await page.locator('.rm-st--door .rm-banner--door').boundingBox()
  const h1 = await page.locator('.rm-st--door h1').boundingBox()
  expect(art.x).toBeGreaterThanOrEqual(h1.x + h1.width - 1)
  expect(art.width).toBeLessThan(1440 * 0.4)
  expect(art.y + art.height).toBeLessThanOrEqual(900)
  expect(errors).toEqual([])
})
