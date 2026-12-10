import { expect, test } from '@playwright/test'
import { mockOptionalApis } from './visualSupport.js'
import { STUDIES } from '../../src/pages/study/studies.ts'
import { studyOutline } from '../../src/pages/study/studyOutline.ts'
import { ROADMAP_EDGES } from '../../src/pages/study/roadmap/roadmapData.ts'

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


test('room403 + scenes renders its own scroll home with a stage; compact keeps the compact one', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.rm-scroll h1')).toBeVisible()
  await expect(page.locator('.cine-root')).toHaveCount(0)
  await expect(page.locator('.rm-scroll')).toHaveAttribute('data-stage', 'on')
  await expect(page.locator('.rm-stage')).toHaveAttribute('aria-hidden', 'true')
  const compact = await page.context().newPage()
  await setup(compact, { layout: 'compact' })
  await compact.goto('/')
  await expect(compact.locator('.rm-scroll')).toHaveCount(0)
})

test('the intro line and both buttons are there from the first frame; headings are whole when scrolling stops', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/', { waitUntil: 'commit' })
  await expect(page.locator('.rm-scroll')).toHaveAttribute('data-motion', 'on')
  const first = await page.evaluate(() => [...document.querySelectorAll('.rm-opening h1 .rm-hline, .rm-opening .rm-actions')].map((el) => [getComputedStyle(el).animationName, getComputedStyle(el).opacity, getComputedStyle(el).clipPath]))
  expect(first.length).toBeGreaterThan(1)
  for (const [name, opacity, clip] of first) { expect(name).toBe('none'); expect(opacity).toBe('1'); expect(clip).toBe('none') }
  await expect(page.getByRole('link', { name: /지원하기|모집 알림 받기/ }).first()).toBeVisible()
  await expect(page.getByRole('link', { name: '활동 둘러보기' })).toBeVisible()
  for (const id of ['rm-now', 'rm-term', 'rm-works', 'rm-try', 'rm-learn', 'rm-join']) {
    await page.evaluate((x) => scrollTo(0, document.getElementById(x).getBoundingClientRect().top + scrollY - 80), id)
    await expect.poll(() => page.evaluate((x) => { const h = document.querySelector(`#${x} h2`); const cs = getComputedStyle(h); const b = getComputedStyle(h.closest('.rm-st__body')); return `${cs.opacity}|${cs.clipPath}|${b.opacity}|${b.transform}` }, id)).toBe('1|none|1|none')
  }
})

test('the camera follows the scroll, reversibly, and the plan lights the current station', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.rm-scroll')).toHaveAttribute('data-motion', 'on')
  const cam = () => page.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('.rm-world')).transform).m41)
  await page.evaluate(() => scrollTo(0, 0))
  await expect.poll(cam).toBeLessThanOrEqual(0)
  const start = await cam()
  await page.evaluate(() => { const el = document.getElementById('rm-try'); scrollTo(0, el.getBoundingClientRect().top + scrollY) })
  await expect.poll(cam).toBeLessThan(start - 3000)
  await expect(page.locator('.rm-map a[aria-current]')).toHaveAttribute('aria-label', /직접 풀어 보기/)
  await page.evaluate(() => scrollTo(0, 0))
  await expect.poll(cam).toBeCloseTo(start, 0)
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

test('with motion allowed the judge runs itself once per visit', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await page.locator('#rm-try').scrollIntoViewIfNeeded()
  await page.mouse.wheel(0, 200)
  await expect(page.locator('.rm-judge__verdict[data-v="ac"]')).toBeVisible({ timeout: 25000 })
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
  await expect(page.locator('#rm-learn .rm-gl')).toHaveCount(5)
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

test('phone: one column, no stage or plan, two works and a short judge example with a way into the problem', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(page.locator('.rm-scroll h1')).toBeVisible()
  await expect(page.locator('.rm-stage')).toHaveCount(0)
  await expect(page.locator('.rm-map')).toBeHidden()
  await expect(page.locator('#rm-works .rm-card')).toHaveCount(2)
  await expect(page.locator('.rm-judge__open').getByRole('link', { name: '문제 열기' })).toBeVisible()
  await expect(page.locator('.rm-case')).toHaveCount(0)
})
