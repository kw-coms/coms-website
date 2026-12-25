import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { asMember, mockActivityTimeline, mockOptionalApis } from './visualSupport.js'

// The one-screen home of the retro theme (RetroHome). It draws the same entries as the shared CompactHome.

const seoulDay = (offset) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', dateStyle: 'short' }).format(Date.now() + offset * 86_400_000)
const happening = (title, offset, resolvedStatus) => [{ id: 1, title, kind: 'ACTIVITY', kindLabel: '행사', resolvedStatus, eventDate: seoulDay(offset), dateLabel: seoulDay(offset), timelineTerm: '2026 2학기' }]
const LONG_TITLE = '2027학년도 1학기 신입 부원 환영회와 연합 프로젝트 발표회'

async function openHome(page, { theme = 'retro', mode = 'light', lead = 'intro', member = false, timeline, settings } = {}) {
  await mockOptionalApis(page)
  await mockActivityTimeline(page)
  if (timeline) await page.route('**/api/club-activities/timeline', (route) => route.fulfill({ json: timeline }))
  if (settings) await page.route('**/api/site-settings', (route) => route.fulfill({ json: settings }))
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
    const timeline = happening('종강총회', 3, 'CONFIRMED')
    await openHome(page, { member, timeline })
    const shared = await context.newPage()
    await openHome(shared, { theme: 'standard', member, timeline })
    await expect(shared.locator('main a[href="/activities#act-upcoming"]')).toBeVisible()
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

for (const [name, offset, status, note] of [['next', 3, 'CONFIRMED', '다음 일정, D-3'], ['latest', -3, 'DONE', /^최근 활동, \d+월\s\d+일$/]]) {
  test(`a phone shows when the ${name} activity is, on a row of its own`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 })
    await openHome(page, { timeline: happening(LONG_TITLE, offset, status) })
    const row = page.locator('.rs-home [data-id="event"]')
    await expect(row.locator('small')).toHaveText(note)
    const box = await row.locator('small').boundingBox()
    expect(box.width).toBeGreaterThan(60)
    expect((await row.boundingBox()).width).toBeGreaterThan(240)
  })
}

test('a long recruit title wraps, so the recruiting state stays readable on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await openHome(page, { settings: { recruitCohort: '2027학년도 1학기 제61기 신입부원', recruitMode: 'PERIOD', recruitStartAt: `${seoulDay(20)}T09:00`, recruitEndAt: `${seoulDay(40)}T18:00` } })
  const title = page.locator('#recruit h2')
  await expect(title).toContainText('모집 예정')
  expect(await title.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true)
})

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

test('a phone says that the outside events are the ones that close this week', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openHome(page)
  const note = page.locator('.rs-home [data-id="opportunities"] small')
  await expect(note).toHaveText('7일 내 신청 마감 보기')
  expect((await note.boundingBox()).width).toBeGreaterThan(60)
})
