import { expect, test } from '@playwright/test'
import { mockOptionalApis } from './visualSupport.js'

// The phone home of the five opt-in scroll themes: a guest (no activities, no member apps) gets no empty boxes, each theme fits
// 5 screens without the footer, and the study shelf (one pane per field) can be reached by keyboard focus.
const THEMES = [
  ['terminal', '.tm-scroll', '#tm-learn'],
  ['retro', '.rs-scroll', '#rs-learn'],
  ['blueprint', '.bp-scroll', '#bp-learn'],
  ['room403', '.rm-scroll', '#rm-learn'],
  ['folio', '.fs-scroll', '#fs-learn'],
]
const EMPTY = '.tm-empty, .rs-empty, .bp-empty, .rm-empty, .fs-empty'

test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

for (const [theme, root, learn] of THEMES) {
  test(`${theme}: a guest's phone home is at most 5 screens, has no empty box, and the study shelf is reachable by keyboard`, async ({ page }) => {
    await page.addInitScript((t) => {
      try {
        localStorage.setItem('kwcoms-appearance-theme:v1', t)
        localStorage.setItem('kwcoms-home-layout:v1', 'scenes')
        localStorage.setItem('kwcoms-intro-style:v1', 'off')
        sessionStorage.setItem('coms.intro.played:v1', '1')
      } catch { /* no storage */ }
    }, theme)
    await mockOptionalApis(page)
    await page.route('**/api/site-settings', (route) => route.fulfill({ json: {} }))
    await page.route('**/api/club-activities/timeline', (route) => route.fulfill({ json: [] }))
    await page.route('**/api/club-projects', (route) => route.fulfill({ json: [] }))
    await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: [] }))
    await page.goto('/')
    await expect(page.locator(root)).toBeVisible()
    await expect(page.locator(`${learn} .ks-shelf__pane`)).toHaveCount(6)
    // the data has arrived (nothing is loading any more): then no part waits for activities or apps
    await page.waitForLoadState('networkidle')
    await expect(page.locator(EMPTY)).toHaveCount(0)
    const screens = await page.locator(root).evaluate((el) => el.getBoundingClientRect().height / window.innerHeight)
    expect(screens).toBeLessThanOrEqual(5)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)

    // keyboard: the last link of the first pane is followed by the first link of the second pane, which the browser scrolls into view
    const links = page.locator(`${learn} .ks-shelf__pane:nth-child(1) a`)
    await links.last().focus()
    await page.keyboard.press('Tab')
    const second = page.locator(`${learn} .ks-shelf__pane:nth-child(2)`)
    await expect(second.locator('a:focus')).toHaveCount(1)
    await expect.poll(async () => {
      const box = await second.boundingBox()
      return box ? box.x >= -1 && box.x + box.width <= 391 : false
    }).toBe(true)
  })
}
