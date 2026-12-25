import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { asMember, mockActivityTimeline, mockOptionalApis, trackPageErrors } from './visualSupport.js'

// The one-screen home of the blueprint theme (BlueprintHome): the logo cube in third-angle projection, each view beside the pages of its
// group. It draws the same entries as the shared CompactHome.

const seoulDay = (offset) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', dateStyle: 'short' }).format(Date.now() + offset * 86_400_000)
const happening = (title, offset, resolvedStatus) => [{ id: 1, title, kind: 'ACTIVITY', kindLabel: '행사', resolvedStatus, eventDate: seoulDay(offset), dateLabel: seoulDay(offset), timelineTerm: '2026 2학기' }]

async function openHome(page, { theme = 'blueprint', mode = 'dark', lead = 'intro', member = false, timeline, title } = {}) {
  await mockOptionalApis(page)
  await mockActivityTimeline(page)
  if (timeline) await page.route('**/api/club-activities/timeline', (route) => route.fulfill({ json: timeline }))
  if (title) await page.route('**/api/site-settings', (route) => route.fulfill({ json: { semesterLabel: 's', recruitmentStatus: '60기 모집 중', recruitmentPeriod: '상시 접수', recruitRoom: '복지관 403호', homeHeroTitle: title, homeHeroCopy: '배우고, 만들고, 성장하는 동아리.', contactLinks: [] } }))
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
  await expect(page.locator(theme === 'blueprint' ? '.bp-home' : '.compact-home')).toBeVisible()
  if (member) await expect(page.locator('main a[href="/weekly"]')).toBeVisible()
}

const linksOf = (page) => page.locator('main a[href]').evaluateAll((links) => [...new Set(links.map((link) => link.getAttribute('href')))].sort())
const picture = (page) => page.locator('.bph-cube canvas').evaluate((canvas) => canvas.toDataURL())
const inked = (page) => page.locator('.bph-cube canvas').evaluate((canvas) => canvas.width > 0 && canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.some((value) => value > 0))

for (const member of [false, true]) {
  const who = member ? 'member' : 'guest'

  test(`the blueprint one-screen home has every link of the shared one (${who})`, async ({ page, context }) => {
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
    test(`the blueprint one-screen home fits ${width}px (${who})`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await openHome(page, { member })
      const report = await page.evaluate((target) => {
        const links = [...document.querySelectorAll('.bp-home a')].map((link) => [link.textContent, link.getBoundingClientRect()])
        const [lead, views] = ['.bph-lead', '.bph-views'].map((part) => document.querySelector(part).getBoundingClientRect())
        return {
          overflow: document.documentElement.scrollWidth - window.innerWidth,
          small: links.filter(([, box]) => box.width < target || box.height < target).map(([text]) => text),
          overlapping: links.filter(([, a], i) => links.some(([, b], j) => i !== j && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1)).map(([text]) => text),
          leadOverViews: lead.right > views.left && lead.bottom > views.top,
        }
      }, width < 1024 ? 44 : 32)
      expect(report).toEqual({ overflow: 0, small: [], overlapping: [], leadOverViews: false })
    })
  }

  test(`the blueprint one-screen home needs no scrolling on a desktop (${who})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openHome(page, { member })
    const block = await page.locator('.bp-tb').boundingBox()
    expect(block.y + block.height).toBeLessThanOrEqual(900)
  })

  for (const mode of ['light', 'dark']) {
    test(`the blueprint one-screen home has no axe violations (${who}, ${mode})`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await openHome(page, { member, mode })
      const { violations } = await new AxeBuilder({ page }).include('main').analyze()
      expect(violations.map((item) => [item.id, item.nodes.map((node) => node.target)])).toEqual([])
    })
  }
}

test('the logo cube turns, and stands still under reduced motion', async ({ page }) => {
  const errors = trackPageErrors(page)
  await openHome(page)
  await expect(page.locator('.bp-home')).toHaveAttribute('data-motion', 'on')
  await expect.poll(() => inked(page)).toBe(true)
  const first = await picture(page)
  await expect.poll(() => picture(page)).not.toBe(first)

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(page.locator('.bp-home')).not.toHaveAttribute('data-motion', 'on')
  await expect.poll(() => inked(page)).toBe(true)
  await page.waitForTimeout(300) // the still picture is drawn on the next frame
  const still = await picture(page)
  await page.waitForTimeout(700)
  expect(await picture(page)).toBe(still)
  expect(errors).toEqual([])
})

test('pointing at a group lights its view and turns the cube to it', async ({ page }) => {
  await openHome(page)
  const learn = page.locator('.bph-view#activities')
  await expect(learn).not.toHaveAttribute('data-on')
  await learn.getByRole('link').first().focus()
  await expect(learn).toHaveAttribute('data-on', 'true')
  await page.locator('.bph-view#projects').hover()
  await expect(page.locator('.bph-view#projects')).toHaveAttribute('data-on', 'true')
})

test('the three views line up as a third-angle projection', async ({ page }) => {
  for (const width of [1440, 1366, 1100, 768]) {
    await page.setViewportSize({ width, height: 900 })
    if (width === 1440) await openHome(page)
    const box = (face) => page.locator(`.bph-view[data-face="${face}"] svg`).boundingBox()
    const [front, top, right] = [await box('C'), await box('S'), await box('M')]
    expect(Math.abs(top.x - front.x)).toBeLessThan(1)
    expect(top.y + top.height).toBeLessThan(front.y)
    expect(Math.abs(right.y - front.y)).toBeLessThan(1)
    expect(front.x + front.width).toBeLessThan(right.x)
    expect([top.width, right.width]).toEqual([front.width, front.width])
  }
})

test('the floating button covers no text of the title block', async ({ page }) => {
  for (const [width, height] of [[1440, 900], [1366, 768], [768, 1024], [390, 844], [320, 640]]) {
    await page.setViewportSize({ width, height })
    if (width === 1440) await openHome(page)
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    // The question button from a tablet up; on a phone it is in the top bar and the back-to-top button has the corner.
    const floating = page.locator(width < 768 ? '.coms-to-top.is-visible' : '.coms-ask-trigger')
    await expect(floating).toBeVisible()
    await expect(floating).toHaveCSS('opacity', '1')
    const block = await page.locator('.bp-home .bp-tb').boundingBox()
    expect(block.x + block.width, `${width}px`).toBeLessThanOrEqual((await floating.boundingBox()).x)
  }
})

test('a phone shows when the next activity is', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await openHome(page, { timeline: happening('2027학년도 1학기 신입 부원 환영회와 연합 프로젝트 발표회', 3, 'CONFIRMED') })
  const note = page.locator('.bp-home [data-id="event"] small')
  await expect(note).toHaveText('다음 일정, D-3')
  expect((await note.boundingBox()).width).toBeGreaterThan(60)
})

test('nothing floats over the recruit buttons on the first screen of an iPhone', async ({ page }) => {
  await page.setViewportSize({ width: 402, height: 714 }) // measured: iPhone 17, Safari, bars shown
  await openHome(page)
  await expect(page.locator('.coms-ask-trigger')).toBeHidden()
  const ask = await page.getByRole('button', { name: '질문하기' }).boundingBox()
  for (const link of await page.locator('.bp-actions a').all()) {
    const box = await link.boundingBox()
    expect(box.y, 'the question button is in the top bar').toBeGreaterThanOrEqual(ask.y + ask.height)
  }
})

test('the site layout decides which group comes first on a phone, and the keyboard follows the drawing on a desktop', async ({ page }) => {
  const order = () => page.locator('.bph-view').evaluateAll((views) => views.map((view) => view.id))
  await page.setViewportSize({ width: 390, height: 844 })
  await openHome(page, { lead: 'works' })
  expect(await order()).toEqual(['projects', 'about', 'activities'])
  await page.setViewportSize({ width: 700, height: 900 })
  await expect.poll(order).toEqual(['activities', 'about', 'projects'])
  await page.setViewportSize({ width: 699, height: 900 }) // the widest single column
  await expect.poll(order).toEqual(['projects', 'about', 'activities'])
})

for (const lead of ['learn', 'works']) {
  test(`the cube keeps swaying around the face of the ${lead} layout`, async ({ page }) => {
    await openHome(page, { lead })
    await page.waitForTimeout(2500) // it has turned to that face by now
    const first = await picture(page)
    await expect.poll(() => picture(page)).not.toBe(first)
  })
}

test('links are finger sized on a wide touch screen', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1366, height: 1024 }, hasTouch: true, isMobile: true })
  const page = await context.newPage()
  await openHome(page, { member: true })
  expect(await page.locator('.bp-home a').evaluateAll((links) => links.filter((link) => link.getBoundingClientRect().height < 44).map((link) => link.textContent))).toEqual([])
  await context.close()
})

for (const member of [false, true]) {
  test(`the works layout shows the circuit photo and still fits a desktop (${member ? 'member' : 'guest'})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openHome(page, { lead: 'works', member })
    const photo = page.getByRole('img', { name: /회로 Lab에서 아두이노/ })
    await expect(photo).toBeInViewport({ ratio: 1 })
    expect(await photo.evaluate((image) => image.decode().then(() => image.naturalWidth))).toBeGreaterThan(0)
    const foot = await page.locator('.bp-tb').boundingBox()
    expect(foot.y + foot.height).toBeLessThanOrEqual(900)
  })
}

test('the date of the activity does not end under the back-to-top button on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openHome(page, { timeline: happening('종강총회', -3, 'DONE') })
  const note = await page.locator('main [data-id="event"] small').boundingBox()
  expect(note.x + note.width).toBeLessThanOrEqual((await page.locator('.coms-to-top').boundingBox()).x)
})

test('the question button is the round icon where the drawing reaches its corner', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 800 })
  await openHome(page)
  expect((await page.locator('.coms-ask-trigger').boundingBox()).width).toBeLessThanOrEqual(48)
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(page.locator('.coms-ask-trigger span')).toBeVisible()
})

test('the longest club name still leaves the title block on the first screen', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openHome(page, { title: '가'.repeat(120) })
  await expect(page.locator('h1')).toHaveText('가'.repeat(120))
  const block = await page.locator('.bp-tb').boundingBox()
  expect(block.y + block.height).toBeLessThanOrEqual(900)
})
