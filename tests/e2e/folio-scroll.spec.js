import { expect, test } from '@playwright/test'
import { mockOptionalApis } from './visualSupport.js'

// The scroll home of the folio theme (folio + home layout "scenes"): its own page, one left edge, a code judge that
// really runs in the browser, and everything readable without motion.
const TIMELINE = [
  { id: 1, title: '알고리즘 스터디', kind: 'STUDY', kindLabel: '스터디', resolvedStatus: 'DONE', eventDate: '2026-10-02' },
  { id: 2, title: '해커톤', kind: 'EVENT', kindLabel: '행사', resolvedStatus: 'DONE', eventDate: '2026-11-14' },
  { id: 3, title: '송년회', kind: 'EVENT', kindLabel: '행사', resolvedStatus: 'PLANNED', eventDate: '2027-01-10' },
]

const setup = async (page, { layout = 'scenes', theme = 'dark' } = {}) => {
  await page.addInitScript(([l, t]) => {
    try {
      localStorage.setItem('kwcoms-appearance-theme:v1', 'folio')
      localStorage.setItem('kwcoms-home-layout:v1', l)
      localStorage.setItem('kwcoms-theme-mode:v2', t)
      localStorage.setItem('kwcoms-intro-style:v1', 'off')
      sessionStorage.setItem('coms.intro.played:v1', '1')
    } catch { /* sandboxed judge frame has no storage */ }
  }, [layout, theme])
  await mockOptionalApis(page)
  await page.route('**/api/site-settings', (route) => route.fulfill({ json: {} }))
  await page.route('**/api/club-activities/timeline', (route) => route.fulfill({ json: TIMELINE }))
}

test.use({ serviceWorkers: 'block' })

test('folio + scenes renders its own scroll home; compact keeps the compact one', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.fs-scroll h1')).toBeVisible()
  await expect(page.locator('.cine-root')).toHaveCount(0)
  await expect(page.locator('.folio-home')).toHaveCount(0)
  await page.getByRole('button', { name: /화면 설정/ }).first().click()
  await expect(page.locator('[data-home-layout]').first()).toBeVisible()

  const compact = await page.context().newPage()
  await setup(compact, { layout: 'compact' })
  await compact.goto('/')
  await expect(compact.locator('.folio-home h1')).toBeVisible()
  await expect(compact.locator('.fs-scroll')).toHaveCount(0)
})

test('header, every section and the footer share one left edge at 1440 and 1920', async ({ page }) => {
  await setup(page)
  for (const width of [1440, 1920]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/')
    await expect(page.locator('.fs-scroll h1')).toBeVisible()
    const logo = await page.locator('.apple-global-nav-brand img').first().evaluate((el) => Math.round(el.getBoundingClientRect().left))
    const edges = await page.evaluate(() => {
      const left = (el) => Math.round(el.getBoundingClientRect().left)
      const sel = ['.fs-opening h1', '.fs-index ol', '.fs-section .fs-head', '.fs-section .fs-rule', '.fs-wordmark', 'footer .apple-footer-note']
      return sel.flatMap((s) => [...document.querySelectorAll(s)].map((el) => [s, left(el)]))
    })
    expect(edges.length).toBeGreaterThan(8)
    for (const [selector, x] of edges) expect(x, `${selector} at ${width}`).toBe(logo)
  }
})

test('no sideways overflow at 390, and nothing is hidden under reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await setup(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(page.locator('.fs-scroll h1')).toBeVisible()
  await expect(page.locator('.fs-scroll')).not.toHaveAttribute('data-motion', 'on')
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(over).toBe(0)
  // Finished numbers and every heading are already there without scrolling.
  await expect(page.locator('.fs-figures')).toContainText('3')
  for (const name of ['지금', '동아리가 한 일', '직접 풀어 보기', '부원이 만든 것', '함께하려면']) await expect(page.getByRole('heading', { level: 2, name })).toBeAttached()
  // Phones get the read-only still with a link to the full feature.
  await expect(page.locator('.fs-judge[data-compact] a[href^="/study/algorithms"]').first()).toBeAttached()
  await expect(page.locator('.fs-judge .lj-src')).toHaveCount(0)
})

test('the judge panel loads on approach, waits for the visitor, then really judges', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.fs-scroll h1')).toBeVisible()
  await expect(page.locator('.fs-judge .lj-src')).toHaveCount(0)
  await page.locator('#fs-try').scrollIntoViewIfNeeded()
  const editor = page.getByRole('textbox', { name: /JavaScript 코드 편집기/ })
  await expect(editor).toBeVisible()
  // Nothing runs on its own: no frame, no verdict.
  await expect(page.locator('.fs-judge__frame')).toHaveCount(0)
  await expect(page.locator('.fs-case[data-c="ok"]')).toHaveCount(0)
  await page.getByRole('button', { name: /^제출/ }).click()
  await expect(page.locator('.fs-judge__verdict[data-v="ac"]')).toBeVisible({ timeout: 20000 })
  await expect(page.locator('.fs-case[data-c="ok"]')).toHaveCount(10)
  // One changed character gives a real wrong answer.
  const code = await editor.inputValue()
  await editor.fill(code.replace('tails[mid] < x', 'tails[mid] <= x'))
  await editor.press('ControlOrMeta+Enter')
  await expect(page.locator('.fs-judge__verdict[data-v="wa"]')).toBeVisible({ timeout: 20000 })
})
