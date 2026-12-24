import { expect, test } from '@playwright/test'
import { expectLiteHome, forceLite, mockOptionalApis, trackPageErrors } from './visualSupport.js'
import { STUDIES } from '../../src/pages/study/studies.ts'
import { ROADMAP_TRACKS } from '../../src/pages/study/roadmap/roadmapData.ts'

// The scroll home of the terminal theme (home layout "scenes"): one terminal that stays on screen (tree, main pane, monitor,
// status line), scrolling advances the session, the prompt really works, the judge really runs in the browser, and without
// motion or on a phone everything is one readable log.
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
      localStorage.setItem('kwcoms-appearance-theme:v1', 'terminal')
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

const spoken = (locator) => locator.evaluate((el) => { const walk = (n) => (n.nodeType === 3 ? n.textContent : n.nodeType === 1 && n.getAttribute('aria-hidden') !== 'true' ? [...n.childNodes].map(walk).join('') : ''); return walk(el) })

test('terminal + scenes renders its own scroll home; compact its one-screen home', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.tm-scroll h1')).toBeVisible()
  await expect(page.locator('.fs-scroll')).toHaveCount(0)
  const compact = await page.context().newPage()
  await setup(compact, { layout: 'compact' })
  await compact.goto('/')
  await expect(compact.locator('.tm-home h1')).toBeVisible()
  await expect(compact.locator('#tm-intro')).toHaveCount(0)
})

test('the intro line and both buttons are there from the first frame, inside the pinned window', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/', { waitUntil: 'commit' })
  await expect(page.locator('.tm-scroll')).toHaveAttribute('data-motion', 'on')
  await expect(page.locator('.tm-scroll')).toHaveAttribute('data-pin', '')
  const first = await page.evaluate(() => [...document.querySelectorAll('#tm-intro h1 .tm-hline, #tm-intro .tm-actions, #tm-intro .tm-cta')].map((el) => [getComputedStyle(el).animationName, getComputedStyle(el).opacity, getComputedStyle(el).clipPath]))
  expect(first.length).toBeGreaterThan(2)
  for (const [name, opacity, clip] of first) { expect(name).toBe('none'); expect(opacity).toBe('1'); expect(clip).toBe('none') }
  const box = await page.locator('#tm-intro .tm-cta--go').boundingBox()
  expect(box.y + box.height).toBeLessThan(900)
  for (const name of ['파일 목록', '상태', '이 페이지의 구성']) await expect(page.getByRole('navigation', { name }).or(page.getByLabel(name, { exact: true })).first()).toBeAttached()
})

test('scrolling advances the session; the tree and the status line follow; the end releases to the footer', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  const stepOf = () => page.locator('.tm-scroll').getAttribute('data-step')
  await expect.poll(stepOf).toBe('0')
  const track = await page.evaluate(() => document.querySelector('.tm-track').offsetHeight)
  expect(track).toBeGreaterThan(900 * 3)
  const order = await page.evaluate(() => [...document.querySelectorAll('.tm-step')].map((s) => s.id))
  expect(order).toEqual(['tm-intro', 'tm-now', 'tm-club', 'tm-try', 'tm-learn', 'tm-join'])
  const seen = new Set()
  for (let i = 0; i < 40; i++) { await page.mouse.wheel(0, 120); await page.waitForTimeout(30); seen.add(await stepOf()) }
  expect([...seen].sort()).toEqual(['0', '1', '2', '3', '4', '5'].slice(0, seen.size))
  expect(seen.size).toBeGreaterThanOrEqual(4)
  const step = Number(await stepOf())
  const tree = page.getByRole('navigation', { name: '파일 목록' })
  await expect(tree.locator('a[aria-current="location"]').first()).toBeVisible()
  const status = page.getByRole('navigation', { name: '이 페이지의 구성' })
  await expect(status.locator('a[aria-current="location"]')).toHaveCount(1)
  const logY = await page.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('.tm-log')).transform).f)
  expect(Math.round(logY)).toBeLessThan(0)
  expect(step).toBeGreaterThan(0)
  await status.getByRole('link', { name: '지금', exact: true }).click()
  await expect.poll(stepOf).toBe('1')
  await tree.getByRole('link', { name: 'study/' }).click()
  await expect.poll(stepOf).toBe('4')
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
  await expect(page.locator('footer').first()).toBeInViewport({ timeout: 5000 })
})

test('the prompt really works: help, ls, unknown commands, jumps, Tab completion, history, clear', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  const input = page.getByRole('textbox', { name: 'guest@coms:~$' })
  const stepOf = () => page.locator('.tm-scroll').getAttribute('data-step')
  const run = async (text) => { await input.fill(text); await input.press('Enter') }
  const log = page.getByRole('log', { name: '명령 결과' })
  await run('help')
  for (const c of ['cat now.txt', 'ls activities', 'ls apps', 'tree study', './judge', './join', 'clear']) await expect(log).toContainText(c)
  await run('ls')
  await expect(log.getByRole('link', { name: 'now.txt' })).toBeVisible()
  await run('rm -rf /')
  await expect(log).toContainText('command not found: rm')
  await run('cat now.txt')
  await expect.poll(stepOf).toBe('1')
  await run('ls apps')
  await expect.poll(stepOf).toBe('2')
  await run('tree study')
  await expect.poll(stepOf).toBe('4')
  await run('./judge')
  await expect.poll(stepOf).toBe('3')
  await run('./join')
  await expect.poll(stepOf).toBe('5')
  await input.fill('./j')
  await input.press('Tab')
  await expect(log).toContainText('./judge')
  await input.fill('cat n')
  await input.press('Tab')
  await expect(input).toHaveValue('cat now.txt')
  await input.fill('')
  await input.press('ArrowUp')
  await expect(input).toHaveValue('./join')
  await run('help')
  await run('clear')
  await expect(page.locator('.tm-sh[data-open]')).toHaveCount(0)
})

test('tabbing into a step that is not on screen brings it on screen', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await page.locator('#tm-learn a').first().focus()
  await expect.poll(() => page.locator('.tm-scroll').getAttribute('data-step')).toBe('4')
  expect(await page.evaluate(() => document.querySelector('.tm-view').scrollTop)).toBe(0)
})

test('real data: activities, apps, figures and the roadmap order are drawn from their sources', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.tm-scroll h1')).toBeVisible()
  const rows = page.locator('#tm-club .tm-ls:not(.tm-ls--apps) > li')
  await expect(rows).toHaveCount(TIMELINE.length)
  for (const text of await rows.allInnerTexts()) expect(text).toMatch(/진행 중|예정|마침/)
  // The featured work leads the now screen, a few more apps are listed, the rest is one real link.
  await expect(page.locator('#tm-club .tm-ls--apps > li')).toHaveCount(PROJECTS.length - 1)
  await expect(page.locator('#tm-club').getByRole('link', { name: `… 1개 더 보기` })).toHaveAttribute('href', '/apps')
  await expect(page.locator('#tm-club .tm-total').first()).toContainText(`total ${TIMELINE.length}`)
  expect(await spoken(page.locator('.tm-boot'))).toContain(`1969년 · ${new Date().getFullYear() - 1969}주년`)
  const now = page.locator('#tm-now .tm-now')
  await expect(now.locator('.tm-card--lead')).toContainText(TIMELINE[1].title)
  await expect(now.locator('.tm-card--work')).toContainText(PROJECTS[0].title)
  await expect(now.locator('.tm-card--recruit')).toContainText('모집')
  const ctf = page.locator('.tm-figs--mon li', { hasText: 'CTF 문제' })
  expect((await spoken(ctf.locator('.tm-figs__n'))).replace(/,/g, '')).toBe(String(CTF.length))
  await expect(page.locator('#tm-learn .tm-grp')).toHaveCount(ROADMAP_TRACKS.length)
  await expect(page.locator('#tm-learn .tm-grp').getByRole('list', { name: '알고리즘 트랙', exact: true })).toBeVisible()
  await expect(page.locator('#tm-learn .tm-grp a')).toHaveCount(STUDIES.length)
})

test('the judge runs itself once with motion when its step is reached, and judges for real by hand', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.tm-scroll')).toHaveAttribute('data-motion', 'on')
  await page.getByRole('navigation', { name: '이 페이지의 구성' }).getByRole('link', { name: '직접 풀기' }).click()
  await expect(page.locator('.tm-judge__verdict[data-v="ac"]')).toBeVisible({ timeout: 25000 })
  await expect(page.locator('.tm-case[data-c="ok"]')).toHaveCount(10)
  await expect(page.locator('.tm-mon__judge')).toHaveText('AC')
  const editor = page.getByRole('textbox', { name: /JavaScript 코드 편집기/ })
  const code = await editor.inputValue()
  await editor.fill(code.replace('tails[mid] < x', 'tails[mid] <= x'))
  await editor.press('ControlOrMeta+Enter')
  await expect(page.locator('.tm-judge__verdict[data-v="wa"]')).toBeVisible({ timeout: 20000 })
  await expect(page.locator('.tm-mon__judge')).toHaveText('FAIL')
})

test('no sideways overflow at 390: one column log, collapsible tree, short judge example, nothing clipped', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(page.locator('.tm-scroll h1')).toBeVisible()
  await expect(page.locator('.tm-scroll')).not.toHaveAttribute('data-pin', '')
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  await expect(page.locator('.tm-mon')).toBeHidden()
  const toggle = page.getByRole('button', { name: /파일 목록/ })
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(page.locator('#tm-tree-list')).toBeHidden()
  await toggle.click()
  await expect(page.locator('#tm-tree-list')).toBeVisible()
  await page.locator('#tm-tree-list').getByRole('link', { name: 'study/' }).click()
  await expect(page.locator('#tm-learn')).toBeInViewport()
  await expect(page.locator('.tm-judge__open').getByRole('link', { name: '문제 열기' })).toBeAttached()
  await expect(page.locator('.tm-cases')).toHaveCount(0)
  const wide = await page.evaluate(() => [...document.querySelectorAll('.tm-scroll *')].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 1 && !el.closest('.tm-status') && !el.closest('.tm-field') && !el.closest('.tm-judge__code') && !el.closest('.ks-shelf__track') }).map((el) => el.className).slice(0, 5))
  expect(wide).toEqual([])
  // the phone shelves scroll sideways inside their own box; the page itself must not
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
})

test('reduced motion gives the finished plain log: no pinning, nothing hidden, no animation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.tm-scroll h1')).toBeVisible()
  await expect(page.locator('.tm-scroll')).not.toHaveAttribute('data-motion', 'on')
  await expect(page.locator('.tm-scroll')).not.toHaveAttribute('data-pin', '')
  const state = await page.evaluate(() => ({
    typed: [...document.querySelectorAll('.tm-typed')].map((el) => getComputedStyle(el).clipPath),
    hidden: [...document.querySelectorAll('.tm-ls > li, .tm-card, .tm-grp')].filter((el) => getComputedStyle(el).opacity !== '1').length,
    anim: getComputedStyle(document.querySelector('.tm-mark rect')).animationName,
    sticky: getComputedStyle(document.querySelector('.tm-stage')).position,
    mon: getComputedStyle(document.querySelector('.tm-mon')).display,
    log: getComputedStyle(document.querySelector('.tm-log')).transform,
  }))
  expect(state.typed.every((c) => c === 'none')).toBe(true)
  expect(state.hidden).toBe(0)
  expect(state.anim).toBe('none')
  expect(state.sticky).toBe('static')
  expect(state.mon).toBe('none')
  expect(state.log).toBe('none')
  await expect(page.locator('.tm-figs--log')).toBeVisible()
  await page.locator('#tm-try').scrollIntoViewIfNeeded()
  await expect(page.locator('.tm-judge__frame')).toHaveCount(0)
  await page.getByRole('button', { name: /^제출/ }).click()
  await expect(page.locator('.tm-judge__verdict[data-v="ac"]')).toBeVisible({ timeout: 20000 })
})

test('light mode is its own paper design, not an inverted dark one', async ({ page }) => {
  await setup(page, { theme: 'light' })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.tm-scroll h1')).toBeVisible()
  const css = await page.evaluate(() => { const cs = getComputedStyle(document.querySelector('.tm-scroll')); return { bg: cs.backgroundColor, img: cs.backgroundImage, scan: getComputedStyle(document.querySelector('.tm-scroll'), '::before').display } })
  expect(css.bg).toBe('rgb(242, 240, 225)')
  expect(css.img).toContain('repeating-linear-gradient')
  expect(css.scan).toBe('none')
})

// Optional blocks: terminal form (history lines, photos/, tail notices/, thanks), only while the API has them.
const OPTIONAL = {
  '**/api/albums': [{ id: 7, title: '봄 MT', description: null, activityId: null, publicAlbum: true, photoCount: 12, coverPhotoId: 71, createdAt: '2026-04-01T00:00:00Z', groupId: null, groupName: null, eventDate: '2026-04-01' }],
  '**/api/records': { records: [{ id: 1, title: '교내 해커톤 대상', category: 'HACKATHON', awardedOn: '2026-05-01', award: '대상', medal: 'GOLD', members: [], status: 'APPROVED' }], stats: { total: 4, thisYear: 1, gold: 1, silver: 0, bronze: 0 } },
  '**/api/cohorts': [{ generation: '19기', year: 2019, members: 8, projects: 1, studyGroups: 0, events: null, awards: 0, hasCover: false, coverRev: null, summary: null }, { generation: '60기', year: 2026, members: 20, projects: 2, studyGroups: 1, events: 3, awards: 1, hasCover: false, coverRev: null, summary: null }],
  '**/api/hackathon/events': [{ id: 3, title: '2026 가을 해커톤', year: 2026, semester: 2, open: true, allowGuestReviews: false, startsAt: null, endsAt: null, status: 'IN_PROGRESS', resultsPublished: false, theme: 'x', projectCount: 2 }],
  '**/api/sponsors': [{ id: 1, name: '골드', color: null, description: null, sortOrder: 0, sponsors: [{ id: 9, name: 'ACME 후원', tierId: 1, logoUrl: null, linkUrl: 'https://acme.example', description: null, sinceDate: null, untilDate: null, anonymous: false }] }],
  '**/api/notices': [{ id: 5, title: '정기 모임 안내', createdAt: '2026-12-01T00:00:00Z' }],
}

test('optional blocks show real values and links, with their own files and commands', async ({ page }) => {
  await setup(page)
  for (const [url, json] of Object.entries(OPTIONAL)) await page.route(url, (route) => route.fulfill({ json }))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  const log = page.locator('.tm-log')
  await expect(log.locator('.tm-boot')).toContainText('19기–60기')
  await expect(log.locator('.tm-boot')).toContainText('부원 28명')
  await expect(log.locator('.tm-boot a[href="/hackathon/3"]')).toContainText('2026 가을 해커톤')
  await expect(log.locator('.tm-boot')).toContainText('수상·대회 4건')
  await expect(log.locator('.tm-photos a[href="/albums/7"] img')).toHaveCount(1)
  await expect(log.locator('.tm-photos')).toContainText('봄 MT')
  await expect(log.locator('.tm-tail')).toContainText('정기 모임 안내')
  await expect(log.locator('.tm-thanks a[href="https://acme.example"]')).toContainText('ACME 후원')
  const tree = page.locator('.tm-tree')
  for (const name of ['history.log', 'photos/', 'notices/', 'thanks']) await expect(tree).toContainText(name)
  await page.getByRole('textbox', { name: 'guest@coms:~$' }).fill('help')
  await page.getByRole('textbox', { name: 'guest@coms:~$' }).press('Enter')
  await expect(page.locator('.tm-sh__help')).toContainText('cat history.log')
  await page.getByRole('textbox', { name: 'guest@coms:~$' }).fill('ls photos')
  await page.getByRole('textbox', { name: 'guest@coms:~$' }).press('Enter')
  await expect(page.locator('.tm-scroll')).toHaveAttribute('data-step', '2')
})

test('with no optional data there is no block, heading, command or file for them', async ({ page }) => {
  await setup(page)
  for (const url of Object.keys(OPTIONAL)) await page.route(url, (route) => route.fulfill(url.includes('records') ? { json: { records: [], stats: { total: 0 } } } : url.includes('albums') ? { status: 500, json: {} } : { json: [] }))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.tm-scroll h1')).toBeVisible()
  await expect(page.locator('.tm-photos, .tm-tail, .tm-thanks')).toHaveCount(0)
  await expect(page.locator('.tm-boot')).not.toContainText('이력')
  await expect(page.locator('.tm-tree')).not.toContainText(/history\.log|photos\/|notices\/|thanks/)
  await page.getByRole('textbox', { name: 'guest@coms:~$' }).fill('help')
  await page.getByRole('textbox', { name: 'guest@coms:~$' }).press('Enter')
  await expect(page.locator('.tm-sh__help')).not.toContainText(/history|photos|notices|thanks/)
  await expect(page.locator('.tm-scroll h2:empty')).toHaveCount(0)
})

// Lite look (effects off): the page must still be a finished composition at both sizes, with no page error.
for (const [size, view] of [['desktop', { width: 1440, height: 900 }], ['tablet', { width: 800, height: 1000 }], ['phone', { width: 390, height: 844 }]]) {
  test(`lite look keeps every section readable on terminal (${size})`, async ({ page }) => {
    const errors = trackPageErrors(page)
    await setup(page)
    await forceLite(page)
    await page.setViewportSize(view)
    await page.goto('/')
    await expectLiteHome(page)

    expect(errors).toEqual([])
  })
}
