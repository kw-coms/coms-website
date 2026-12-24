import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { asMember, mockActivityTimeline, mockOptionalApis } from './visualSupport.js'

// The one-screen home of the retro theme (RetroHome). It draws the same entries as the shared CompactHome.

async function openHome(page, { theme = 'retro', mode = 'light', lead = 'intro', member = false } = {}) {
  await mockOptionalApis(page)
  await mockActivityTimeline(page)
  if (member) {
    await asMember(page)
    await page.route('**/api/weekly', (route) => route.fulfill({ json: { weekStart: '2026-12-21', weekEnd: '2026-12-27', sections: [] } }))
  }
  await page.addInitScript(([appearance, colorMode, siteLayout]) => {
    sessionStorage.setItem('coms.intro.played:v1', '1')
    localStorage.setItem('kwcoms-appearance-theme:v1', appearance)
    localStorage.setItem('kwcoms-theme-mode:v2', colorMode)
    localStorage.setItem('kwcoms-home-layout:v1', 'compact')
    localStorage.setItem('kwcoms-site-layout:v1', siteLayout)
  }, [theme, mode, lead])
  await page.goto('/')
  await expect(page.locator(theme === 'retro' ? '.rs-home' : '.compact-home')).toBeVisible()
  if (member) await expect(page.locator('main a[href="/weekly"]')).toBeVisible()
}

const linksOf = (page) => page.locator('main a[href]').evaluateAll((links) => [...new Set(links.map((link) => link.getAttribute('href')))].sort())

for (const member of [false, true]) {
  test(`the retro one-screen home has every link of the shared one (${member ? 'member' : 'guest'})`, async ({ page, context }) => {
    await openHome(page, { member })
    const shared = await context.newPage()
    await openHome(shared, { theme: 'standard', member })
    const expected = await linksOf(shared)
    expect(expected.length).toBeGreaterThan(10)
    await expect.poll(() => linksOf(page)).toEqual(expected)
  })

  for (const [width, height] of [[1440, 900], [768, 1024], [390, 844], [320, 640]]) {
    test(`the retro one-screen home fits ${width}px (${member ? 'member' : 'guest'})`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await openHome(page, { member })
      const report = await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        small: [...document.querySelectorAll('.rs-home a')].filter((link) => {
          const box = link.getBoundingClientRect()
          return box.width < 44 || box.height < 44
        }).map((link) => link.textContent),
      }))
      expect(report).toEqual({ overflow: 0, small: [] })
    })
  }

  for (const mode of ['light', 'dark']) {
    test(`the retro one-screen home has no axe violations (${member ? 'member' : 'guest'}, ${mode})`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await openHome(page, { member, mode })
      const { violations } = await new AxeBuilder({ page }).include('main').analyze()
      expect(violations.map((item) => [item.id, item.nodes.map((node) => node.target)])).toEqual([])
    })
  }
}

test('the site layout decides which window comes first', async ({ page }) => {
  await openHome(page, { lead: 'works' })
  await expect(page.locator('.rs-home__lead h2')).toHaveText('작품과 대회')
  await expect(page.locator('.rs-home__lead img')).toBeVisible()
})

test('the windows open once, and not at all under reduced motion', async ({ page }) => {
  await openHome(page)
  await expect(page.locator('.rs-home')).toHaveAttribute('data-motion', 'on')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(page.locator('.rs-home')).not.toHaveAttribute('data-motion', 'on')
})
