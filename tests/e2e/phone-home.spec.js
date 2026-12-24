import { expect, test } from '@playwright/test'
import { mockOptionalApis } from './visualSupport.js'

// Phone redesign (at most 640px): the site footer folds into closed rows, and the standard theme's
// scroll home is at most seven screens long.

const PHONE = { width: 390, height: 844 }
const skipIntro = (page) => page.addInitScript(() => {
  sessionStorage.setItem('coms.intro.played:v1', '1')
  localStorage.setItem('kwcoms-intro-style:v1', 'off')
})

test.use({ viewport: PHONE })

test('footer sitemap groups are closed rows of at least 48px on a phone and open by tap or keyboard', async ({ page }) => {
  await skipIntro(page)
  await mockOptionalApis(page)
  await page.goto('/about')
  const footer = page.locator('footer.appearance-control')
  const sitemap = footer.getByRole('navigation', { name: '사이트맵' })
  const rows = sitemap.locator('summary')
  await expect(rows).toHaveCount(3)
  for (const row of await rows.all()) {
    expect((await row.boundingBox()).height).toBeGreaterThanOrEqual(48)
  }
  await expect(sitemap.locator('details[open]')).toHaveCount(0)
  expect(await footer.evaluate((el) => el.offsetHeight), 'the closed footer is at most 0.8 screen').toBeLessThanOrEqual(PHONE.height * 0.8)

  // Closed: the links stay in the document but are not shown.
  const link = sitemap.getByRole('link', { name: '소개', exact: true })
  await expect(link).toBeHidden()
  await expect(sitemap.locator('a[href="/about"]')).toHaveCount(1)

  // Several can be open at once; the chevron turns.
  await rows.nth(0).click()
  await rows.nth(1).click()
  await expect(sitemap.locator('details[open]')).toHaveCount(2)
  await expect(link).toBeVisible()
  const chevron = rows.nth(0).locator('.apple-footer-chevron')
  expect(await chevron.evaluate((el) => getComputedStyle(el).transform)).not.toBe('none')

  // Keyboard: the summary takes focus and Space toggles it.
  await rows.nth(2).focus()
  await page.keyboard.press('Space')
  await expect(sitemap.locator('details[open]')).toHaveCount(3)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
})

test('footer sitemap keeps every group open without a click on a wider screen', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 800 })
  await skipIntro(page)
  await mockOptionalApis(page)
  await page.goto('/about')
  const sitemap = page.locator('footer.appearance-control').getByRole('navigation', { name: '사이트맵' })
  await expect(sitemap.locator('summary')).toHaveCount(0)
  await expect(sitemap.getByRole('link', { name: '소개', exact: true })).toBeVisible()
})

test('the standard scroll home is at most seven screens at 390x844, with no sideways overflow from 320 to 640', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('kwcoms-home-layout:v1', 'scenes')
    localStorage.setItem('kwcoms-appearance-theme:v1', 'standard')
  })
  await skipIntro(page)
  await mockOptionalApis(page)
  await page.goto('/')
  await expect(page.locator('#recruit')).toBeAttached()
  await expect(page.locator('footer.appearance-control')).toBeAttached()
  await page.waitForLoadState('networkidle')
  const height = await page.evaluate(() => document.documentElement.scrollHeight)
  expect(height / PHONE.height, `the page is ${(height / PHONE.height).toFixed(2)} screens`).toBeLessThanOrEqual(7)

  // The lists are rows that scroll sideways: one card is about 82% wide, so the next one shows.
  const shelf = page.locator('.scene-activities .scene-shelf')
  await expect(shelf).toBeVisible()
  expect(await shelf.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
  const [card, row] = await shelf.evaluate((el) => [el.children[0].getBoundingClientRect().width, el.clientWidth])
  expect(card / row).toBeGreaterThan(0.75)
  expect(card / row).toBeLessThan(0.88)

  for (const width of [320, 360, 390, 640]) {
    await page.setViewportSize({ width, height: PHONE.height })
    await page.waitForTimeout(150)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}px`).toBeLessThanOrEqual(0)
  }
})
