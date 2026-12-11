import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { asMember, mockOptionalApis } from './visualSupport.js'

test.beforeEach(async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/api/study-progress**', (route) => route.fulfill({ json: [] }))
})

const current = (page) => page.locator('section.part.is-current')

test('reader aids: chapter finish block, [ ] and arrow keys, quiz toggle, settings and resume', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/study/sql')
  await expect(page.locator('section#start')).toBeVisible()
  await expect(page.locator('section#read')).toBeHidden()

  // The first chapter ends in its finish block: a way forward, none backward.
  const finish = page.locator('section#start .step-finish')
  await expect(finish.getByRole('button', { name: '다 읽었어요 · 다음 장' })).toBeVisible()
  await expect(finish.getByRole('button', { name: '이전 장' })).toHaveCount(0)

  // ] and → go to the next chapter (focus lands on its heading), [ and ← come back; typing in an editor keeps them quiet.
  await page.keyboard.press(']')
  await expect(current(page)).toHaveAttribute('id', 'read')
  await expect(page.locator('#read h2')).toBeFocused()
  await expect(page).toHaveURL(/\/study\/sql#read$/)
  await page.keyboard.press('ArrowLeft')
  await expect(current(page)).toHaveAttribute('id', 'start')
  // (the lesson has no text box of its own here; the real playground editor is covered in study-step-reader.spec.js)
  const editor = await page.evaluateHandle(() => { const box = document.createElement('textarea'); box.setAttribute('aria-label', '시험용'); document.querySelector('.study-page').append(box); return box })
  await editor.evaluate((el) => el.focus())
  await page.keyboard.press(']')
  await page.keyboard.press('ArrowRight')
  await expect(current(page)).toHaveAttribute('id', 'start')
  await editor.evaluate((el) => el.remove())

  // Quiz: one button opens every answer, again closes them.
  const quiz = page.locator('section#start .quiz')
  await quiz.scrollIntoViewIfNeeded()
  await quiz.getByRole('button', { name: '정답 모두 펼치기' }).click()
  expect(await quiz.locator('details[open]').count()).toBe(await quiz.locator('details').count())
  await quiz.getByRole('button', { name: '정답 모두 접기' }).click()
  await expect(quiz.locator('details[open]')).toHaveCount(0)

  // Settings persist across reloads; the wide column is wider than the default one.
  const width = () => page.locator('.study-main').evaluate((el) => Math.round(el.getBoundingClientRect().width))
  await page.setViewportSize({ width: 1440, height: 900 })
  expect(await width()).toBe(1040)
  await page.getByRole('button', { name: '목차' }).click()
  const sheet = page.getByRole('dialog', { name: '읽기 도우미' })
  await sheet.getByRole('button', { name: '크게', exact: true }).click()
  await sheet.getByRole('button', { name: '넓게' }).click()
  await page.keyboard.press('Escape')
  await expect(page.locator('.study-page')).toHaveAttribute('data-reader-size', '1')
  expect(await width()).toBe(1240)

  // A section inside another chapter opens that chapter; the saved position is the chapter, and offered again on the next visit.
  await page.evaluate(() => { location.hash = '#rd-null' })
  await expect(current(page)).toHaveAttribute('id', 'read')
  await expect.poll(() => page.evaluate(() => localStorage.getItem('coms-study-pos:sql'))).toBe('read')
  await page.goto('/study/sql')
  await expect(page.locator('.study-page')).toHaveAttribute('data-reader-wide', 'true')
  await expect(current(page)).toHaveAttribute('id', 'start')
  const resume = page.getByRole('region', { name: '이어서 읽기' })
  await expect(resume).toBeVisible()
  await resume.getByRole('button', { name: '이어서 읽기', exact: true }).click()
  await expect(current(page)).toHaveAttribute('id', 'read')
  await expect(resume).toHaveCount(0)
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
  await expect(current(page)).toHaveAttribute('id', 'join')
  await expect.poll(() => page.evaluate(() => Math.round(document.getElementById('jn-basic').getBoundingClientRect().top))).toBeLessThan(200)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
