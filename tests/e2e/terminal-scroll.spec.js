import { expect, test } from '@playwright/test'
import { mockOptionalApis } from './visualSupport.js'
import { STUDIES } from '../../src/pages/study/studies.ts'

// The scroll home of the terminal theme (folio + home layout "scenes"): its own page, one left edge, a code judge that
// really runs in the browser, and everything readable without motion.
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

test('terminal + scenes renders its own scroll home; compact keeps the shared one', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.tm-scroll h1')).toBeVisible()
  await expect(page.locator('.fs-scroll')).toHaveCount(0)
  const compact = await page.context().newPage()
  await setup(compact, { layout: 'compact' })
  await compact.goto('/')
  await expect(compact.locator('.tm-scroll')).toHaveCount(0)
})

test('the intro line and both buttons are there from the first frame; headings are whole when scrolling stops', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/', { waitUntil: 'commit' })
  await expect(page.locator('.tm-scroll')).toHaveAttribute('data-motion', 'on')
  const first = await page.evaluate(() => [...document.querySelectorAll('.tm-opening h1 .tm-hline, .tm-opening .tm-actions, .tm-opening .tm-cta')].map((el) => [getComputedStyle(el).animationName, getComputedStyle(el).opacity, getComputedStyle(el).clipPath]))
  expect(first.length).toBeGreaterThan(2)
  for (const [name, opacity, clip] of first) { expect(name).toBe('none'); expect(opacity).toBe('1'); expect(clip).toBe('none') }
  for (const id of ['tm-now', 'tm-club', 'tm-try', 'tm-learn', 'tm-join']) {
    await page.evaluate((x) => scrollTo(0, document.getElementById(x).getBoundingClientRect().top + scrollY - 140), id)
    await expect.poll(() => page.evaluate((x) => { const h = document.querySelector(`#${x} h2`); const cs = getComputedStyle(h); const t = h.querySelector('.tm-typed'); return `${cs.opacity}|${cs.transform}|${cs.clipPath}|${getComputedStyle(t).clipPath}` }, id)).toMatch(/^1\|none\|none\|inset\(0px( 0%)?( 0px){0,2}( 0px)?\)$/)
  }
})

test('headings are real, named in Korean, and the status line navigates', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  for (const name of ['지금', '활동과 작품', '직접 풀어 보기', '배울 것', '함께하려면']) await expect(page.getByRole('heading', { level: 2, name })).toBeAttached()
  const nav = page.getByRole('navigation', { name: '이 페이지의 구성' })
  await nav.getByRole('link', { name: /직접 풀기/ }).click()
  await expect(nav.getByRole('link', { name: /직접 풀기/ })).toHaveAttribute('aria-current', 'location')
})

test('real data: activities, apps, figures and the roadmap order are drawn from their sources', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.tm-scroll h1')).toBeVisible()
  const rows = page.locator('#tm-club .tm-ls:not(.tm-ls--apps) > li')
  await expect(rows).toHaveCount(TIMELINE.length)
  for (const text of await rows.allInnerTexts()) expect(text).toMatch(/진행 중|예정|마침/)
  await expect(page.locator('#tm-club .tm-ls--apps > li')).toHaveCount(PROJECTS.length)
  await expect(page.locator('#tm-club .tm-total').first()).toContainText(`total ${TIMELINE.length}`)
  expect(await spoken(page.locator('.tm-boot'))).toContain(`1969년 · ${new Date().getFullYear() - 1969}주년`)
  await expect(page.locator('#tm-now .tm-now').first()).toContainText(TIMELINE[1].title)
  const ctf = page.locator('.tm-figs li', { hasText: 'CTF 문제' })
  expect((await spoken(ctf.locator('.tm-figs__n'))).replace(/,/g, '')).toBe(String(CTF.length))
  await expect(page.locator('#tm-learn .tm-grp')).toHaveCount(5)
  await expect(page.locator('#tm-learn .tm-grp a')).toHaveCount(STUDIES.length)
  const first = await page.evaluate(() => document.querySelector('#tm-now .tm-now').compareDocumentPosition(document.querySelector('.tm-figs')) & Node.DOCUMENT_POSITION_FOLLOWING)
  expect(first).toBeTruthy()
})

test('the judge loads on approach, runs itself once with motion, and judges for real by hand', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.tm-scroll')).toHaveAttribute('data-motion', 'on')
  await page.locator('#tm-try').scrollIntoViewIfNeeded()
  await page.mouse.wheel(0, 200)
  await expect(page.locator('.tm-judge__verdict[data-v="ac"]')).toBeVisible({ timeout: 25000 })
  await expect(page.locator('.tm-case[data-c="ok"]')).toHaveCount(10)
  const editor = page.getByRole('textbox', { name: /JavaScript 코드 편집기/ })
  const code = await editor.inputValue()
  await editor.fill(code.replace('tails[mid] < x', 'tails[mid] <= x'))
  await editor.press('ControlOrMeta+Enter')
  await expect(page.locator('.tm-judge__verdict[data-v="wa"]')).toBeVisible({ timeout: 20000 })
})

test('no sideways overflow at 390, phone gets the short judge example, nothing is clipped', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(page.locator('.tm-scroll h1')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  await expect(page.locator('.tm-judge__open').getByRole('link', { name: '문제 열기' })).toBeAttached()
  await expect(page.locator('.tm-cases')).toHaveCount(0)
  const wide = await page.evaluate(() => [...document.querySelectorAll('.tm-scroll *')].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 1 && !el.closest('.tm-status') && !el.closest('.tm-field') && !el.closest('.tm-judge__code') }).map((el) => el.className).slice(0, 5))
  expect(wide).toEqual([])
})

test('reduced motion gives the finished still page: nothing hidden, no animation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.tm-scroll h1')).toBeVisible()
  await expect(page.locator('.tm-scroll')).not.toHaveAttribute('data-motion', 'on')
  const state = await page.evaluate(() => ({
    typed: [...document.querySelectorAll('.tm-typed')].map((el) => getComputedStyle(el).clipPath),
    hidden: [...document.querySelectorAll('.tm-ls > li, .tm-now, .tm-grp')].filter((el) => getComputedStyle(el).opacity !== '1').length,
    anim: getComputedStyle(document.querySelector('.tm-mark rect')).animationName,
  }))
  expect(state.typed.every((c) => c === 'none')).toBe(true)
  expect(state.hidden).toBe(0)
  expect(state.anim).toBe('none')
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
