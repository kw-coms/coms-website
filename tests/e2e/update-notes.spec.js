import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { mockOptionalApis } from './visualSupport.js'

test.use({ reducedMotion: 'reduce' })

const seenKey = 'kwcoms-update-note-seen:v1'
const oldNote = '2026-11-15:01'
const toast = (page) => page.getByRole('status').filter({ hasText: '사이트가 업데이트됐어요' })

for (const theme of ['light', 'dark']) {
  for (const { width, height, perf } of [
    { width: 1440, height: 900, perf: 'full' },
    { width: 390, height: 844, perf: 'lite' },
  ]) {
    test(`public update notes at ${width}px in ${theme}, ${perf}`, async ({ page }, testInfo) => {
      await mockOptionalApis(page)
      await page.setViewportSize({ width, height })
      await page.addInitScript(({ theme, perf }) => {
        localStorage.setItem('kwcoms-theme-mode:v2', theme)
        localStorage.setItem('kwcoms-perf-mode:v1', perf)
      }, { theme, perf })
      await page.goto('/updates')
      await expect(page.locator('html')).toHaveAttribute('data-theme-mode', theme)
      await expect(page.locator('html')).toHaveAttribute('data-perf', perf)
      await expect(page).toHaveTitle("업데이트 소식 | KW COM's")
      const main = page.getByRole('main')
      await expect(main.getByRole('heading', { level: 1, name: '업데이트 소식' })).toBeVisible()
      const groups = main.getByRole('region')
      const studyUpdate = main.getByRole('region', { name: '2026년 12월 11일' })
      await expect(studyUpdate.getByText('새 기능', { exact: true }).first()).toBeVisible()
      await expect(studyUpdate.getByText('개선', { exact: true }).first()).toBeVisible()
      await expect(main.getByText('고침', { exact: true }).first()).toBeVisible()
      await expect(studyUpdate.getByText(/강의 11개/)).toBeVisible()
      const dates = await groups.locator('h2 time').evaluateAll((times) => times.map((time) => time.dateTime))
      expect(dates.length).toBeGreaterThan(1)
      expect(dates).toEqual([...new Set(dates)].sort().reverse())
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
      await expect(page.getByRole('contentinfo').getByRole('link', { name: '업데이트 소식' })).toHaveAttribute('href', '/updates')
      await expect(toast(page)).toHaveCount(0)
      await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), seenKey)).toMatch(/^\d{4}-\d{2}-\d{2}:\d{2}$/)

      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
      expect(violations.filter(({ impact }) => impact === 'serious' || impact === 'critical')).toEqual([])
      await page.screenshot({ path: testInfo.outputPath(`updates-${theme}-${width}x${height}.png`) })
    })
  }
}

test('a returning browser can dismiss the update toast and it stays dismissed', async ({ page }, testInfo) => {
  await mockOptionalApis(page)
  await page.goto('/about')
  await expect(toast(page)).toHaveCount(0)
  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), seenKey)).not.toBeNull()
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [seenKey, oldNote])
  await page.reload()
  await expect(toast(page)).toBeVisible()
  await expect(toast(page).getByRole('link', { name: '무엇이 바뀌었나 보기' })).toHaveAttribute('href', '/updates')
  await page.screenshot({ path: testInfo.outputPath('updates-toast.png') })
  await toast(page).getByRole('button', { name: '알림 닫기' }).click()
  await expect(toast(page)).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(toast(page)).toHaveCount(0)
})

test('the update toast opens the notes in the same document', async ({ page }) => {
  await mockOptionalApis(page)
  await page.addInitScript(([key, value]) => {
    if (localStorage.getItem(key) === null) localStorage.setItem(key, value)
  }, [seenKey, oldNote])
  await page.goto('/about')
  await toast(page).getByRole('link', { name: '무엇이 바뀌었나 보기' }).click()
  await expect(page).toHaveURL(/\/updates$/)
  await expect(page.getByRole('heading', { level: 1, name: '업데이트 소식' })).toBeVisible()
  await expect(toast(page)).toHaveCount(0)
})

for (const theme of ['', 'terminal', 'retro', 'blueprint', 'room403', 'folio']) {
  test.describe(`update toast on a phone, ${theme || 'default'} theme`, () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
    test('it is in the middle of the screen and its button text is in the middle of the button', async ({ page }) => {
      await mockOptionalApis(page)
      await page.addInitScript(([key, value, theme]) => {
        localStorage.setItem(key, value)
        if (theme) localStorage.setItem('kwcoms-appearance-theme:v1', theme)
      }, [seenKey, oldNote, theme])
      await page.goto('/about')
      const box = await toast(page).boundingBox()
      expect(Math.abs(box.x - (390 - box.x - box.width)), 'the same gap on both sides').toBeLessThanOrEqual(1)
      for (const part of [toast(page).getByRole('link'), toast(page).getByRole('button')]) {
        const { height, width, x, y } = await part.evaluate((node) => {
          const range = document.createRange()
          range.selectNodeContents(node)
          const [text, button] = [range.getBoundingClientRect(), node.getBoundingClientRect()]
          return { height: button.height, width: button.width, x: text.left + text.width / 2 - button.left - button.width / 2, y: text.top + text.height / 2 - button.top - button.height / 2 }
        })
        expect(Math.min(height, width)).toBeGreaterThanOrEqual(44)
        expect(Math.abs(y), 'vertical middle').toBeLessThanOrEqual(2)
        expect(Math.abs(x), 'horizontal middle').toBeLessThanOrEqual(2)
      }
      const message = await toast(page).locator('.coms-toast-message').evaluate((node) => node.getBoundingClientRect().height / parseFloat(getComputedStyle(node).lineHeight))
      expect(Math.round(message), 'the message is on one line').toBe(1)
    })
  })
}
