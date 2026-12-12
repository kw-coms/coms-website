import { mkdirSync, readFileSync } from 'node:fs'
import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { asMember, mockOptionalApis } from './visualSupport.js'

const ctfSource = new URL('../../backend/src/main/resources/ctf/crypto-more.json', import.meta.url)
const { id, number, title, category, difficulty } = JSON.parse(readFileSync(ctfSource, 'utf8'))
  .find((entry) => entry.id === 'crypto-caesar-five')
const ctf = { id, number, title, category, difficulty, tier: 0, summary: '', points: 200, solvedCount: 0 }

test.use({ reducedMotion: 'reduce' })

async function member(page) {
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/api/study-progress**', (route) => {
    const courseId = new URL(route.request().url()).pathname.split('/')[3]
    return route.fulfill({ json: courseId ? { courseId, chapters: [], practices: [] } : [] })
  })
  await page.route('**/study/api/club', (route) => route.fulfill({ json: {
    stats: {}, count: 0, median: null, ownVote: null, canVote: false,
  } }))
  await page.route('**/study/api/progress**', (route) => route.fulfill({ json: new URL(route.request().url()).searchParams.has('view')
    ? [] : { solved: [], solvedToday: 0, streak: 0 } }))
}

async function ctfMember(page) {
  await member(page)
  await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: [ctf] }))
  await page.route(`**/api/ctf/challenges/${id}`, (route) => route.fulfill({ json: {
    challenge: ctf,
    briefing: '알파벳 이동을 분석하세요.',
    hint: '알파벳 순서를 확인하세요.',
    flagFormat: 'COMS{...}',
    artifacts: [],
    recentSolvers: [],
  } }))
  await page.route('**/api/ctf/progress', (route) => route.fulfill({ json: { solvedIds: [] } }))
  await page.route('**/api/ctf/challenges/*/vote', (route) => route.fulfill({ json: { count: 0, median: null, ownVote: null, canVote: false } }))
  await page.route('**/api/ctf/challenges/*/solvers', (route) => route.fulfill({ json: [] }))
}

test('C chapter end offers a real algorithm problem link that opens its numbered page', async ({ page }) => {
  await member(page)
  await page.goto('/study/c#types')
  const block = page.locator('section#types .chapter-problems')
  await expect(block).toBeVisible()
  await expect(block.getByRole('heading', { name: '이 장으로 풀어 볼 문제' })).toBeVisible()
  await expect(page.locator('section#types a[href="/study/algorithms/11001?lang=c"]')).toHaveCount(1)
  await expect(page.locator('section#types a[href="/study/algorithms/1001?lang=c"]')).toHaveCount(1)
  const link = block.getByRole('link', { name: /A\+B/ })
  await expect(link).toHaveAttribute('href', '/study/algorithms/11001?lang=c')
  await link.click()
  await expect(page).toHaveURL(/\/study\/algorithms\/11001\?lang=c$/)
  await expect(page.locator('.pj-number')).toContainText('11001')
})

test('a chapter with curated problems ends in one problem section: cards first, then the remaining automatic rows', async ({ page }) => {
  await member(page)
  await page.goto('/study/c#types')
  await expect(page.locator('section#types .chapter-problems .ex-inline-row').first()).toBeVisible()
  const shape = await page.evaluate(() => Array.from(document.querySelectorAll('.study-main section.part[id]')).map((section) => {
    const block = section.querySelector('.chapter-problems')
    const list = section.querySelector('.ex-inline')
    return {
      id: section.id,
      blocks: section.querySelectorAll('.chapter-problems').length,
      lists: section.querySelectorAll('.ex-inline').length,
      listInsideBlock: !!(block && list && block.contains(list)),
      cardBeforeRows: !!(block && list && block.querySelector('.chapter-problems-card')?.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING),
      linkAfterRows: !!(block && list && list.compareDocumentPosition(block.querySelector('.chapter-problems-all')) & Node.DOCUMENT_POSITION_FOLLOWING),
      subheading: list?.querySelector('h4')?.textContent ?? null,
      listHeadings: list ? list.querySelectorAll('h3').length : 0,
      blockHeadings: block ? Array.from(block.querySelectorAll('h3')).map((h) => h.textContent) : [],
      rows: list ? list.querySelectorAll('a.ex-inline-row').length : 0,
      listTag: list?.tagName ?? null,
      // A curated card's problem must not come back as an automatic row (compared by path, not the full href).
      repeats: (() => {
        if (!block || !list) return []
        const cardPaths = new Set(Array.from(block.querySelectorAll('.chapter-problems-card')).map((card) => (card.closest('a') ?? card.querySelector('a'))?.pathname))
        return Array.from(list.querySelectorAll('a.ex-inline-row')).map((row) => row.pathname).filter((path) => cardPaths.has(path))
      })(),
    }
  }))
  const curated = shape.filter((chapter) => chapter.blocks > 0)
  expect(curated.length).toBeGreaterThan(0)
  for (const chapter of curated) {
    expect(chapter.blocks, chapter.id).toBe(1)
    expect(chapter.blockHeadings, chapter.id).toEqual(['이 장으로 풀어 볼 문제'])
    expect(chapter.lists, chapter.id).toBeLessThanOrEqual(1)
    if (chapter.lists) {
      expect(chapter.listInsideBlock, chapter.id).toBe(true)
      expect(chapter.cardBeforeRows, chapter.id).toBe(true)
      expect(chapter.linkAfterRows, chapter.id).toBe(true)
      expect(chapter.subheading, chapter.id).toBe('더 풀어 보기')
      expect(chapter.listHeadings, chapter.id).toBe(0)
      expect(chapter.listTag, chapter.id).toBe('DIV')
      expect(chapter.rows, chapter.id).toBeGreaterThan(0)
      expect(chapter.repeats, chapter.id).toEqual([])
    }
  }
  // At least one C chapter keeps both parts, so the merge itself is exercised.
  expect(curated.filter((chapter) => chapter.lists === 1).length).toBeGreaterThan(0)
  // A chapter without curated problems keeps the old standalone list and heading.
  const plain = shape.filter((chapter) => chapter.blocks === 0 && chapter.lists > 0)
  for (const chapter of plain) {
    expect(chapter.listTag, chapter.id).toBe('ASIDE')
    expect(chapter.subheading, chapter.id).toBeNull()
    expect(chapter.listHeadings, chapter.id).toBe(1)
  }
})

test('course practice page groups chapter recommendations under their chapter names', async ({ page }) => {
  await member(page)
  await page.goto('/study/c/practice')
  const group = page.locator('.chapter-problems-group').filter({ hasText: '변수와 자료형' })
  await expect(group).toBeVisible()
  await expect(group.getByRole('link', { name: /A\+B/ })).toHaveAttribute('href', '/study/algorithms/11001?lang=c')
  const { violations } = await new AxeBuilder({ page }).include('.chapter-problems-course').withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(violations.filter(({ impact }) => ['serious', 'critical'].includes(impact))).toEqual([])
})

test('a logged-out learner can see chapter problem links on the course practice page', async ({ page }) => {
  await mockOptionalApis(page)
  await page.goto('/study/c/practice')
  await expect(page.locator('.chapter-problems-group').filter({ hasText: '변수와 자료형' }).getByRole('link', { name: /A\+B/ }))
    .toHaveAttribute('href', '/study/algorithms/11001?lang=c')
})

test('the public lesson preview shows matching problems while the lesson remains gated', async ({ page }) => {
  await mockOptionalApis(page)
  await page.goto('/study/c#types')
  const group = page.locator('section#types.chapter-problems-group')
  await expect(group.getByRole('link', { name: /A\+B/ })).toHaveAttribute('href', '/study/algorithms/11001?lang=c')
  await expect(page.getByRole('heading', { name: '강의 본문은 동아리원만 볼 수 있어요' })).toBeVisible()
  await expect(page.locator('.study-main')).toHaveCount(0)
})

test('a course with only CTF recommendations does not show a no-problems message', async ({ page }) => {
  await mockOptionalApis(page)
  await page.goto('/study/web-hacking/practice')
  await expect(page.locator('.chapter-problems-course').getByRole('link', { name: /응답 형식 확인/ }))
    .toHaveAttribute('href', '/study/ctf/web-response-type')
  await expect(page.getByText('이 강의에는 아직 실습 문제가 없어요.', { exact: false })).toHaveCount(0)
})

test('a SQL problem link selects that exercise on the practice page', async ({ page }) => {
  await member(page)
  await page.goto('/study/sql/practice?problem=sql-read-seminars#sql-practice-title')
  await expect(page.locator('.sql-workspace h3')).toHaveText('세미나 일정 찾기')
  await expect(page.getByRole('navigation', { name: 'SQL 실습 문제' }).getByRole('button', { name: '세미나 일정 찾기' })).toHaveAttribute('aria-current', 'true')
})

test('algorithm problem links back to its C chapter', async ({ page }) => {
  await member(page)
  await page.goto('/study/algorithms/11001?lang=c')
  const backlink = page.locator('.related-chapters').getByRole('link', { name: /C 기초.*2장/ })
  await expect(backlink).toHaveAttribute('href', '/study/c#types')
  const { violations } = await new AxeBuilder({ page }).include('.related-chapters').withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(violations.filter(({ impact }) => ['serious', 'critical'].includes(impact))).toEqual([])
  await backlink.click()
  await expect(page.locator('section#types')).toBeVisible()
})

test('a logged-out learner sees the algorithm problem chapter link', async ({ page }) => {
  await mockOptionalApis(page)
  await page.goto('/study/algorithms/11001?lang=c')
  await expect(page.locator('.related-chapters').getByRole('link', { name: /C 기초.*2장/ }))
    .toHaveAttribute('href', '/study/c#types')
})

test('cryptography chapter links to its CTF challenge and that challenge links back', async ({ page }) => {
  await ctfMember(page)
  await page.goto('/study/crypto#classic')
  const link = page.locator('section#classic .chapter-problems').getByRole('link', { name: new RegExp(title) })
  await expect(link).toHaveAttribute('href', `/study/ctf/${id}`)
  await link.click()
  await expect(page).toHaveURL(new RegExp(`/study/ctf/${number}$`))
  const backlink = page.locator('.related-chapters').getByRole('link', { name: /암호학 기초.*2장/ })
  await expect(backlink).toHaveAttribute('href', '/study/crypto#classic')
  const { violations } = await new AxeBuilder({ page }).include('.related-chapters').withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(violations.filter(({ impact }) => ['serious', 'critical'].includes(impact))).toEqual([])
  await backlink.click()
  await expect(page.locator('section#classic')).toBeVisible()
})

test('a logged-out learner sees the CTF challenge chapter link', async ({ page }) => {
  await mockOptionalApis(page)
  await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: [ctf] }))
  await page.goto(`/study/ctf/${number}`)
  await expect(page.locator('.related-chapters').getByRole('link', { name: /암호학 기초.*2장/ }))
    .toHaveAttribute('href', '/study/crypto#classic')
})

for (const theme of ['light', 'dark']) for (const width of [1440, 390]) {
  test(`chapter recommendation remains accessible at ${width}px in ${theme} mode`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 })
    await page.addInitScript((mode) => localStorage.setItem('kwcoms-theme-mode:v2', mode), theme)
    await member(page)
    await page.goto('/study/c#types')
    const block = page.locator('section#types .chapter-problems')
    await expect(block).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    const { violations } = await new AxeBuilder({ page }).include('.chapter-problems').withTags(['wcag2a', 'wcag2aa']).analyze()
    expect(violations.filter(({ impact }) => ['serious', 'critical'].includes(impact))).toEqual([])
    const name = `chapter-problems-${width}-${theme}.png`
    const directory = process.env.CHAPTER_PROBLEMS_SCREENSHOTS_DIR
    if (directory) mkdirSync(directory, { recursive: true })
    // End the reader's automatic anchor settling the same way a learner does before framing the screenshot.
    await page.mouse.move(width / 2, 250)
    await page.mouse.wheel(0, 1)
    await expect.poll(() => block.evaluate((element) => {
      element.scrollIntoView({ block: 'center', behavior: 'instant' })
      const { top, bottom } = element.getBoundingClientRect()
      return top >= 0 && bottom <= innerHeight
    })).toBe(true)
    await page.screenshot({ path: directory ? `${directory}/${name}` : info.outputPath(name) })
  })
}

test('chapter recommendation remains visible in lite mode at phone width', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => localStorage.setItem('kwcoms-perf-mode:v1', 'lite'))
  await member(page)
  await page.goto('/study/c#types')
  await expect(page.locator('section#types .chapter-problems')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
})
