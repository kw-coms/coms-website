import { expect, test } from '@playwright/test'
import { mockAdminApis, mockOptionalApis } from './visualSupport.js'

// The first screen of the standard one-screen home: a moving wall of members' works, or a row to swipe on phones.
const works = (count) => Array.from({ length: count }, (_, i) => ({
  id: i + 1, title: `작품 ${i + 1}`, madeBy: `부원 ${i + 1}`, category: 'WEBSITE', linkUrl: `https://example.com/${i + 1}`,
  images: [{ id: i + 1, url: `/api/club-projects/${i + 1}/images/${i + 1}` }],
}))

async function withWorks(page, count) {
  await page.route('**/api/club-projects', (route) => route.fulfill({ json: works(count) }))
  await page.route('**/api/club-projects/*/images/*', (route) => route.fulfill({ path: 'public/og-image.jpg', contentType: 'image/jpeg' }))
}

const wall = (page) => page.locator('.works-wall')
// A stop takes effect with the next frame: `ready` waits for it, so the place read is where the wall really stands.
const lift = (page) => page.locator('.works-wall ul').first().evaluate(async (el) => {
  await Promise.all(el.getAnimations().map((move) => move.ready))
  return new DOMMatrix(getComputedStyle(el).transform).f
})
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

test.beforeEach(async ({ page }) => {
  await mockOptionalApis(page)
  await page.addInitScript(() => window.sessionStorage.setItem('coms.intro.played:v1', '1'))
})

test('the wall keeps moving under the pointer, names a work and opens it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await withWorks(page, 8)
  await page.goto('/')
  await expect(wall(page).locator('img').first()).toHaveJSProperty('complete', true)
  await expect(page.getByRole('heading', { level: 1 })).toBeInViewport()

  await page.mouse.move(1150, 420)
  const before = await lift(page)
  await expect.poll(() => lift(page)).not.toBe(before)
  // The pointer rests while the works pass under it: the name is always that of the work under the pointer.
  await expect(wall(page).locator('.is-named span')).toHaveCSS('opacity', '1')
  await page.locator('.works-wall ul').evaluateAll((all) => all.forEach((el) => el.getAnimations().forEach((move) => { move.currentTime += 14_000 })))
  await expect.poll(() => page.evaluate(() => {
    const under = document.elementFromPoint(1150, 420)?.closest('.works-wall a') ?? null
    return under === document.querySelector('.works-wall .is-named')
  })).toBe(true)

  // Half the height of every column is one full round, whatever number of works it holds.
  expect(await wall(page).locator('ul').evaluateAll((all) => all.map((el) => {
    const half = el.children[el.children.length / 2].offsetTop - el.children[0].offsetTop
    return Math.abs(half - (el.offsetHeight / 2 + 9)) <= 1
  }))).toEqual([true, true, true])
  expect(await sideways(page)).toBe(0)

  // Wait for a work under the pointer (it may be over the space between two), then open it.
  await expect(wall(page).locator('.is-named')).toHaveCount(1, { timeout: 8000 })
  await page.mouse.click(1150, 420)
  await expect(page).toHaveURL(/\/apps\/\d+$/)
})

test('the stop button and the question button do not meet on a low screen', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 640 })
  await withWorks(page, 9)
  await page.goto('/')
  const stop = await page.getByRole('button', { name: '작품 움직임 멈추기' }).boundingBox()
  const ask = await page.getByRole('button', { name: /질문하기/ }).first().boundingBox()
  expect(stop.y + stop.height).toBeLessThan(ask.y)
})

test('the wall stops with its button and the keyboard goes past the works', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await withWorks(page, 9)
  await page.goto('/')
  await page.getByRole('link', { name: '모집 공지', exact: true }).first().focus()
  await page.keyboard.press('Tab')
  const stop = page.getByRole('button', { name: '작품 움직임 멈추기' })
  await expect(stop).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: '작품 다시 움직이기' })).toBeFocused()
  const at = await lift(page)
  await page.waitForTimeout(300)
  expect(await lift(page)).toBe(at)
  await page.keyboard.press('Tab')
  await expect(page.locator('.compact-home').getByRole('link', { name: /스터디 자료/ }).first()).toBeFocused()

  await page.locator('.compact-home').getByRole('link', { name: '지원하기', exact: true }).click()
  await expect(page).toHaveURL(/\/recruit$/)
})

test('a member sees the works as a band with the learning links on the first screen', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await mockAdminApis(page)
  await withWorks(page, 9)
  await page.goto('/')
  await expect(wall(page).locator('img').first()).toHaveJSProperty('complete', true)
  await expect(page.getByRole('list', { name: '배움과 실습' })).toBeInViewport({ ratio: 1 })
})

test('fewer than six pictures keep the plain card', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await withWorks(page, 5)
  await page.goto('/')
  await expect(page.locator('.compact-home__hero .compact-home__now')).toBeVisible()
  await expect(wall(page)).toHaveCount(0)
})

test('works still in review stay off the first screen, also for a manager who gets them listed', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await withWorks(page, 0)
  await page.route('**/api/club-projects', (route) => route.fulfill({ json: works(8).map((work, i) => ({ ...work, reviewStatus: i ? 'APPROVED' : 'PENDING' })) }))
  await page.goto('/')
  await expect(wall(page).locator('span', { hasText: /^작품 2/ }).first()).toBeAttached()
  await expect(wall(page).locator('span', { hasText: /^작품 1/ })).toHaveCount(0)
})

test('other page layouts and themes keep their own first screen', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await withWorks(page, 9)
  await page.addInitScript(() => localStorage.setItem('kwcoms-site-layout:v1', 'learn'))
  await page.goto('/')
  await expect(page.locator('.compact-home__hero > :first-child')).toHaveClass(/compact-home__now/)
  await expect(wall(page)).toHaveCount(0)
})

test.describe('with reduced motion', () => {
  test.use({ reducedMotion: 'reduce' })

  test('the wall stands still and needs no button', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await withWorks(page, 9)
    await page.goto('/')
    await expect(wall(page).locator('img').first()).toHaveJSProperty('complete', true)
    const at = await lift(page)
    await page.waitForTimeout(300)
    expect(await lift(page)).toBe(at)
    await expect(wall(page).getByRole('button')).toHaveCount(0)
  })
})

test('a phone gets a row to swipe under the recruit buttons', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await withWorks(page, 9)
  await page.goto('/')
  const row = page.getByRole('region', { name: '부원 작품' })
  await expect(row.getByRole('link', { name: /자세히 보기/ }).first()).toBeInViewport({ ratio: 1 })
  await expect(wall(page)).toHaveCount(0)
  await expect(page.locator('.compact-home').getByRole('link', { name: '지원하기', exact: true })).toBeInViewport({ ratio: 1 })
  expect(await sideways(page)).toBe(0)
  await row.getByRole('link', { name: /자세히 보기/ }).nth(1).click()
  await expect(page).toHaveURL(/\/apps\/\d+$/)
})

test('the smallest phone keeps the learning links on the first screen and the works below them', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await withWorks(page, 9)
  await page.goto('/')
  const learning = page.getByRole('list', { name: '배움과 실습' })
  await expect(learning.getByRole('link', { name: /부원 작품/ })).toBeInViewport({ ratio: 1 })
  const row = page.getByRole('region', { name: '부원 작품' })
  await expect(row).toBeVisible()
  expect((await row.boundingBox()).y).toBeGreaterThan((await learning.boundingBox()).y)
  expect(await sideways(page)).toBe(0)
})
