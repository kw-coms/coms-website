import { expect, test } from '@playwright/test'
import { mockOptionalApis } from './visualSupport.js'
import { STUDIES } from '../../src/pages/study/studies.ts'
import { studyOutline } from '../../src/pages/study/studyOutline.ts'
import { ROADMAP_EDGES } from '../../src/pages/study/roadmap/roadmapData.ts'

// The scroll home of the blueprint theme (blueprint + home layout "scenes"): the club as a set of drawings, a code judge that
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
      localStorage.setItem('kwcoms-appearance-theme:v1', 'blueprint')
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

test('blueprint + scenes renders its own scroll home; the other theme homes are untouched', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.bp-scroll h1')).toBeVisible()
  await expect(page.locator('.fs-scroll')).toHaveCount(0)
  // Wide screen with motion: the key plan replaces the sheet index; one button per region plus the whole sheet.
  await expect(page.getByRole('complementary', { name: '도면 위치' }).getByRole('button')).toHaveCount(8)
  for (const name of ['지금', '활동 일정', '부원 작품', '직접 풀어 보기', '배울 것', '함께하려면']) await expect(page.getByRole('heading', { level: 2, name })).toBeAttached()
})

test('the introduction and both buttons are readable on the first frame, before the drawing is finished', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/', { waitUntil: 'commit' })
  const h1 = page.locator('.bp-scroll h1')
  await expect(h1).toBeVisible()
  await expect(page.getByRole('link', { name: /지원하기|모집 알림 받기/ }).first()).toBeVisible()
  await expect(page.getByRole('link', { name: '활동 둘러보기' }).first()).toBeVisible()
  // Not hidden or faded by the opening: full opacity while the construction lines are still being drawn.
  const opacity = await page.evaluate(() => {
    const out = []
    for (const el of [document.querySelector('.bp-scroll h1'), document.querySelector('.bp-cover .bp-actions')]) for (let n = el; n && !n.classList.contains('bp-scroll'); n = n.parentElement) out.push(Number(getComputedStyle(n).opacity))
    return Math.min(...out)
  })
  expect(opacity).toBe(1)
})

test('no sideways overflow at 390, and nothing is hidden under reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await setup(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(page.locator('.bp-scroll h1')).toBeVisible()
  await expect(page.locator('.bp-scroll')).not.toHaveAttribute('data-motion', 'on')
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  await expect(page.locator('#bp-club .bp-rows > li')).toHaveCount(TIMELINE.length)
  // Under reduced motion every stroke is complete: no dash offset left on a drawn path.
  const hidden = await page.evaluate(() => [...document.querySelectorAll('.bp-scroll .bp-d, .bp-glyph__line')].filter((el) => getComputedStyle(el).strokeDashoffset !== '0px' && getComputedStyle(el).strokeDasharray !== 'none').length)
  expect(hidden).toBe(0)
  await expect(page.locator('.bp-judge[data-compact] a[href^="/study/algorithms"], .bp-judge[data-compact] a[href*="/problems"]').first()).toBeAttached()
  await expect(page.locator('.bp-judge .lj-src')).toHaveCount(0)
})

test('the judge runs for real and each case lights its probe on the bench', async ({ page }) => {
  await setup(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await page.locator('#bp-try').scrollIntoViewIfNeeded()
  await expect(page.getByRole('textbox', { name: /JavaScript 코드 편집기/ })).toBeVisible()
  await expect(page.locator('.bp-bench__bus li[data-c="idle"]')).toHaveCount(10)
  await page.getByRole('button', { name: /^제출/ }).click()
  await expect(page.locator('.bp-judge__verdict[data-v="ac"]')).toBeVisible({ timeout: 20000 })
  await expect(page.locator('.bp-bench__bus li[data-c="ok"]')).toHaveCount(10)
  await expect(page.locator('.bp-bench__out')).toHaveAttribute('data-v', 'ac')
  // A wrong answer is measured too: the bench shows it as a failed probe.
  const editor = page.getByRole('textbox', { name: /JavaScript 코드 편집기/ })
  await editor.fill((await editor.inputValue()).replace('tails[mid] < x', 'tails[mid] <= x'))
  await editor.press('ControlOrMeta+Enter')
  await expect(page.locator('.bp-judge__verdict[data-v="wa"]')).toBeVisible({ timeout: 20000 })
  await expect(page.locator('.bp-bench__out')).toHaveAttribute('data-v', 'wa')
})

test('every region heading is complete once the camera rests on it, light and dark', async ({ page }) => {
  for (const theme of ['dark', 'light']) {
    await setup(page, { theme })
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    await expect(page.locator('.bp-scroll')).toHaveAttribute('data-motion', 'on')
    await expect(page.locator('.bp-runway')).toBeVisible()
    for (const [no, id] of [['A-01', 'bp-now'], ['A-02', 'bp-club'], ['A-03', 'bp-apps'], ['A-04', 'bp-try'], ['A-05', 'bp-learn'], ['A-06', 'bp-join']]) {
      await page.getByRole('button', { name: new RegExp(`${no} .* 영역으로 이동`) }).click()
      await expect(page.locator(`#${id}[data-cur]`)).toHaveCount(1, { timeout: 8000 })
      await page.waitForTimeout(900)
      const state = await page.evaluate((i) => {
        const h = document.querySelector(`#${i} h2`)
        const paper = document.getElementById(i).querySelector('.bp-region__paper')
        const hb = h.getBoundingClientRect()
        const pb = paper.getBoundingClientRect()
        return { clipped: h.scrollWidth > h.clientWidth + 1, inside: hb.left >= pb.left && hb.right <= pb.right, onScreen: hb.top >= 0 && hb.bottom <= window.innerHeight && hb.left >= 0 && hb.right <= window.innerWidth }
      }, id)
      expect(state.clipped, `${theme} ${id} heading clipped`).toBe(false)
      expect(state.inside, `${theme} ${id} heading outside the region`).toBe(true)
      expect(state.onScreen, `${theme} ${id} heading not in view`).toBe(true)
    }
  }
})

test('the home is one master sheet: overview first, the camera follows scroll and focus, the stamp lands at the end', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.bp-runway')).toBeVisible()
  // Overview: the whole sheet is in the window, and the introduction and both buttons are real, visible, clickable controls.
  await page.waitForTimeout(600)
  const board = await page.locator('.bp-board').boundingBox()
  expect(board.x).toBeGreaterThanOrEqual(-1)
  expect(board.x + board.width).toBeLessThanOrEqual(1442)
  expect(board.y + board.height).toBeLessThanOrEqual(902)
  await expect(page.locator('.bp-hud__ref')).toContainText('전체 도면')
  await expect(page.getByRole('link', { name: /지원하기|모집 알림 받기/ }).first()).toBeVisible()
  // Every region is in the DOM in reading order, each with a heading.
  const ids = await page.locator('.bp-region').evaluateAll((els) => els.map((e) => e.id))
  expect(ids).toEqual(['bp-cover', 'bp-now', 'bp-club', 'bp-apps', 'bp-try', 'bp-learn', 'bp-join'])
  // Keyboard focus moving into a region brings the camera there.
  await page.locator('#bp-apps a').first().focus()
  await expect(page.locator('#bp-apps[data-cur]')).toHaveCount(1, { timeout: 8000 })
  await expect(page.locator('.bp-hud__ref')).toContainText('A-03')
  // The key plan jumps; the route's end is the whole sheet again with the approval stamp.
  await page.getByRole('button', { name: /A-06 .* 영역으로 이동/ }).click()
  await expect(page.locator('#bp-join[data-cur]')).toHaveCount(1, { timeout: 8000 })
  await page.evaluate(() => { const rw = document.querySelector('.bp-runway'); const st = document.querySelector('.bp-stage'); window.scrollTo(0, window.scrollY + rw.getBoundingClientRect().bottom - st.offsetHeight - parseFloat(getComputedStyle(st).top) - 4) })
  await expect(page.locator('.bp-board[data-stamp]')).toHaveCount(1, { timeout: 8000 })
  await expect(page.locator('.bp-hud__ref')).toContainText('전체 도면')
})

test('without the camera (phone, reduced motion) the regions are separate sheets, each with a grid reference and a key plan', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(page.locator('.bp-runway')).toHaveCount(0)
  await expect(page.locator('.bp-sheet')).toHaveCount(7)
  await expect(page.locator('.bp-sheet .bp-keyplan')).toHaveCount(7)
  await expect(page.locator('.bp-sheet .bp-ref')).toHaveCount(7)
  await expect(page.locator('#bp-now .bp-ref')).toHaveText(/^[A-H]\d/)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.bp-runway')).toHaveCount(0)
  await expect(page.locator('.bp-sheet')).toHaveCount(7)
})

test('with a guest-shaped response every sheet is drawn from the same data', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.bp-scroll h1')).toBeVisible()
  // A-02: one row per item; undated items put the status on the axis rather than inventing dates.
  await expect(page.locator('#bp-club .bp-rows > li')).toHaveCount(TIMELINE.length)
  await expect(page.locator('#bp-club .bp-sched')).toHaveAttribute('data-mode', 'lane')
  for (const text of await page.locator('#bp-club .bp-rows > li').allInnerTexts()) expect(text).toMatch(/진행 중|예정|마침/)
  // A-03: one plate, balloon and list entry per app.
  await expect(page.locator('#bp-apps .bp-plate')).toHaveCount(PROJECTS.length)
  await expect(page.locator('#bp-apps .bp-parts > li')).toHaveCount(PROJECTS.length)
  // A-05: the wiring has exactly the roadmap's edges and one link per study.
  await expect(page.locator('#bp-learn .bp-wire__edge')).toHaveCount(ROADMAP_EDGES.length)
  await expect(page.locator('#bp-learn .bp-tracks a')).toHaveCount(STUDIES.length)
  // The facts band shows what its sources hold.
  const item = (label) => page.locator('.bp-figures li', { hasText: label })
  expect((await spoken(item('CTF 문제').locator('.bp-figures__n'))).replace(/,/g, '')).toBe(String(CTF.length))
  expect((await spoken(item('부원 앱').locator('.bp-figures__n'))).replace(/,/g, '')).toBe(String(PROJECTS.length))
  expect((await spoken(item('스터디 트랙').locator('.bp-figures__n'))).replace(/,/g, '')).toBe(String(STUDIES.length))
  await expect(item('스터디 트랙').locator('small')).toHaveText(`${STUDIES.reduce((n, t) => n + (studyOutline[t.id]?.length ?? 0), 0)}개 단원`)
  // The cover says the founding year and the anniversary computed from it, and its printed dimensions are the drawing's own.
  await expect(page.locator('.bp-mark__notes')).toContainText(`1969년 · ${new Date().getFullYear() - 1969}주년`)
  await expect(page.locator('.bp-mark__dims')).toContainText('높이 200')
})

test('with dated items the schedule is drawn to scale on a real date axis', async ({ page }) => {
  await setup(page)
  await page.route('**/api/club-activities/timeline', (route) => route.fulfill({ json: [
    { id: 1, title: '개강 총회', kind: 'ACTIVITY', categoryName: '행사', kindLabel: '행사', resolvedStatus: 'DONE', eventDate: '2026-09-01', timelineTerm: '2026 2학기' },
    { id: 2, title: '중간 발표', kind: 'ACTIVITY', categoryName: '행사', kindLabel: '행사', resolvedStatus: 'DONE', eventDate: '2026-10-31', timelineTerm: '2026 2학기' },
    { id: 3, title: '종강총회', kind: 'ACTIVITY', categoryName: '행사', kindLabel: '행사', resolvedStatus: 'PLANNED', eventDate: '2026-12-21', timelineTerm: '2026 2학기' },
  ] }))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('#bp-club .bp-sched')).toHaveAttribute('data-mode', 'date')
  const left = await page.locator('#bp-club .bp-track__pt').evaluateAll((els) => els.map((el) => parseFloat(el.style.left))).then((v) => v.sort((a, b) => a - b))
  const span = Date.parse('2026-12-21') - Date.parse('2026-09-01')
  expect(left[0]).toBeCloseTo(0, 1)
  expect(left[1]).toBeCloseTo(((Date.parse('2026-10-31') - Date.parse('2026-09-01')) / span) * 100, 1)
  expect(left[2]).toBeCloseTo(100, 1)
})
