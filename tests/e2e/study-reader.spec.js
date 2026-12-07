import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { asMember, mockOptionalApis } from './visualSupport.js'

test.beforeEach(async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/api/study-progress**', (route) => route.fulfill({ json: [] }))
})

test('reader aids: chapter pager, [ ] keys, quiz toggle, settings and resume', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/study/sql')
  await expect(page.locator('section#start')).toBeVisible()

  // Next-chapter link ends the first chapter and the first chapter has no previous link.
  const pager = page.locator('section#start .reader-pager')
  await expect(pager.locator('a.next')).toHaveAttribute('href', '#read')
  await expect(pager.locator('a.prev')).toHaveCount(0)

  // ] jumps to the next chapter, but not while typing in an editor.
  await page.keyboard.press(']')
  await expect.poll(() => page.evaluate(() => Math.round(document.getElementById('read').getBoundingClientRect().top))).toBeLessThan(200)
  await page.evaluate(() => window.scrollTo(0, 0))
  const editor = page.locator('textarea').first()
  await editor.focus()
  await page.keyboard.press(']')
  expect(await page.evaluate(() => window.scrollY)).toBeLessThan(50)
  await editor.evaluate((el) => el.blur())

  // Quiz: one button opens every answer, again closes them.
  const quiz = page.locator('section#start .quiz')
  await quiz.scrollIntoViewIfNeeded()
  await quiz.getByRole('button', { name: '정답 모두 펼치기' }).click()
  expect(await quiz.locator('details[open]').count()).toBe(await quiz.locator('details').count())
  await quiz.getByRole('button', { name: '정답 모두 접기' }).click()
  await expect(quiz.locator('details[open]')).toHaveCount(0)

  // Settings persist across reloads.
  await page.getByRole('button', { name: '읽기 설정' }).click()
  const sheet = page.getByRole('dialog', { name: '읽기 도우미' })
  await sheet.getByRole('button', { name: '크게' }).click()
  await sheet.getByRole('button', { name: '넓게' }).click()
  await page.keyboard.press('Escape')
  await expect(page.locator('.study-page')).toHaveAttribute('data-reader-size', '1')
  await page.evaluate(() => document.getElementById('rd-null').scrollIntoView())
  await expect.poll(() => page.evaluate(() => localStorage.getItem('coms-study-pos:sql'))).toBe('rd-null')

  // Back at the top, the resume notice jumps to the saved spot.
  await page.reload()
  await expect(page.locator('.study-page')).toHaveAttribute('data-reader-wide', 'true')
  await page.evaluate(() => window.scrollTo(0, 0))
  const resume = page.getByRole('region', { name: '이어서 읽기' })
  await expect(resume).toBeVisible()
  await resume.getByRole('button', { name: '이어서 읽기' }).click()
  await expect.poll(() => page.evaluate(() => Math.round(document.getElementById('rd-null').getBoundingClientRect().top))).toBeLessThan(200)
})

test('mobile 목차 sheet jumps to a section and nothing overflows at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/study/sql')
  await expect(page.locator('section#start')).toBeVisible()
  await page.getByRole('button', { name: '목차' }).click()
  const sheet = page.getByRole('dialog', { name: '읽기 도우미' })
  const box = await sheet.getByRole('link', { name: 'INNER JOIN과 LEFT JOIN' }).boundingBox()
  expect(box.height).toBeGreaterThanOrEqual(40)
  const axe = await new AxeBuilder({ page }).include('dialog').analyze()
  expect(axe.violations.filter((v) => ['serious', 'critical'].includes(v.impact))).toEqual([])
  await sheet.getByRole('link', { name: 'INNER JOIN과 LEFT JOIN' }).click()
  await expect(sheet).toBeHidden()
  await expect.poll(() => page.evaluate(() => Math.round(document.getElementById('jn-basic').getBoundingClientRect().top))).toBeLessThan(200)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
