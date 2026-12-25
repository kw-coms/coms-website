import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { asMember, mockActivityTimeline, mockOptionalApis, trackPageErrors } from './visualSupport.js'

// The one-screen home of the terminal theme (TerminalHome): the logo cube drawn in characters, the pages in folders, and a prompt that
// opens them. It draws the same entries as the shared CompactHome.

const seoulDay = (offset) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', dateStyle: 'short' }).format(Date.now() + offset * 86_400_000)
const happening = (title, offset, resolvedStatus) => [{ id: 1, title, kind: 'ACTIVITY', kindLabel: '행사', resolvedStatus, eventDate: seoulDay(offset), dateLabel: seoulDay(offset), timelineTerm: '2026 2학기' }]

async function openHome(page, { theme = 'terminal', mode = 'dark', lead = 'intro', member = false, timeline } = {}) {
  await mockOptionalApis(page)
  await mockActivityTimeline(page)
  if (timeline) await page.route('**/api/club-activities/timeline', (route) => route.fulfill({ json: timeline }))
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
  await expect(page.locator(theme === 'terminal' ? '.tm-home' : '.compact-home')).toBeVisible()
  if (member) await expect(page.locator('main a[href="/weekly"]')).toBeVisible()
}

const linksOf = (page) => page.locator('main a[href]').evaluateAll((links) => [...new Set(links.map((link) => link.getAttribute('href')))].sort())
const picture = (page) => page.locator('.tmh-cube canvas').evaluate((canvas) => canvas.toDataURL())
const inked = (page) => page.locator('.tmh-cube canvas').evaluate((canvas) => canvas.width > 0 && canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.some((value) => value > 0))

for (const member of [false, true]) {
  const who = member ? 'member' : 'guest'

  test(`the terminal one-screen home has every link of the shared one (${who})`, async ({ page, context }) => {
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
    test(`the terminal one-screen home fits ${width}px (${who})`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await openHome(page, { member })
      const report = await page.evaluate((target) => {
        const links = [...document.querySelectorAll('.tm-home a')].map((link) => [link.textContent, link.getBoundingClientRect()])
        return {
          overflow: document.documentElement.scrollWidth - window.innerWidth,
          small: links.filter(([, box]) => box.width < target || box.height < target).map(([text]) => text),
          overlapping: links.filter(([, a], i) => links.some(([, b], j) => i !== j && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1)).map(([text]) => text),
          heroOverFolders: document.querySelector('.tmh-lead').getBoundingClientRect().bottom > document.querySelector('.tmh-dirs').getBoundingClientRect().top,
        }
      }, width < 1024 ? 44 : 32)
      expect(report).toEqual({ overflow: 0, small: [], overlapping: [], heroOverFolders: false })
    })
  }

  test(`the terminal one-screen home needs no scrolling on a desktop (${who})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openHome(page, { member })
    const prompt = await page.locator('.tmh-prompt').boundingBox()
    expect(prompt.y + prompt.height).toBeLessThanOrEqual(900)
  })

  for (const mode of ['light', 'dark']) {
    test(`the terminal one-screen home has no axe violations (${who}, ${mode})`, async ({ page }) => {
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
  await expect(page.locator('.tm-home')).toHaveAttribute('data-motion', 'on')
  await expect.poll(() => inked(page)).toBe(true)
  const first = await picture(page)
  await expect.poll(() => picture(page)).not.toBe(first)

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(page.locator('.tm-home')).not.toHaveAttribute('data-motion', 'on')
  await expect.poll(() => inked(page)).toBe(true)
  await page.waitForTimeout(300) // the still picture is drawn on the next frame
  const still = await picture(page)
  await page.waitForTimeout(700)
  expect(await picture(page)).toBe(still)
  expect(errors).toEqual([])
})

test('the prompt opens a page by name, completes with Tab and explains what it does not know', async ({ page }) => {
  await openHome(page)
  const input = page.getByRole('textbox', { name: '명령 입력' })
  const log = page.getByRole('log', { name: '명령 결과' })
  await input.fill('hel')
  await input.press('ArrowUp') // no history yet: the draft stays
  await expect(input).toHaveValue('hel')
  await input.fill('help')
  await input.press('Enter')
  await expect(log).toContainText('폴더 안 보기')
  await input.fill('cd 배움')
  await input.press('Enter')
  await expect(page.locator('.tmh-prompt label')).toHaveText('guest@coms:~/배움$')
  await input.fill('아무말')
  await input.press('Enter')
  await expect(log).toContainText('command not found: 아무말')
  await input.press('ArrowUp')
  await expect(input).toHaveValue('아무말')
  for (const [typed, answer] of [['ps', 'command not found: ps'], ['open', 'open 뒤에 페이지 이름을 써 주세요'], ['ls ..', '작품과 대회/']]) {
    await input.fill(typed)
    await input.press('Enter')
    await expect(page.locator('.tmh-log > div').last()).toContainText(answer)
  }
  await input.fill('clear')
  await input.press('Enter')
  await expect(log).toBeEmpty()

  await input.fill('open 동아리')
  await input.press('Tab')
  await expect(input).toHaveValue('open 동아리 소개')
  await expect(page.locator('.tmh-dirs a[data-hit]')).toHaveText(/동아리 소개/)
  const target = await page.locator('.tmh-dirs a[data-hit]').getAttribute('href')
  await input.press('Enter')
  await expect(page).toHaveURL((url) => url.pathname + url.hash === target)
})

test('Tab completes a name while its last Hangul syllable is still being composed', async ({ page }) => {
  await openHome(page)
  const input = page.getByRole('textbox', { name: '명령 입력' })
  await input.click()
  const ime = await page.context().newCDPSession(page)
  await ime.send('Input.imeSetComposition', { text: '회로', selectionStart: 2, selectionEnd: 2 })
  await input.press('Tab')
  await expect(input).toHaveValue('회로 Lab')
  await expect(input).toBeFocused()
  await page.keyboard.type('!')
  await expect(input).toHaveValue('회로 Lab!')
})

test('the prompt stays in sight when the answers get long', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openHome(page)
  const input = page.getByRole('textbox', { name: '명령 입력' })
  for (let i = 0; i < 3; i++) {
    await input.fill('help')
    await input.press('Enter')
  }
  await expect(page.locator('.tmh-log > div')).toHaveCount(3)
  await expect(input).toBeInViewport({ ratio: 1 })
})

test('a phone shows when the next activity is', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await openHome(page, { timeline: happening('2027학년도 1학기 신입 부원 환영회와 연합 프로젝트 발표회', 3, 'CONFIRMED') })
  const note = page.locator('.tm-home [data-id="event"] small')
  await expect(note).toHaveText('다음 일정, D-3')
  expect((await note.boundingBox()).width).toBeGreaterThan(60)
})

test('nothing floats over the recruit buttons on the first screen of an iPhone', async ({ page }) => {
  await page.setViewportSize({ width: 402, height: 714 }) // measured: iPhone 17, Safari, bars shown
  await openHome(page)
  await expect(page.locator('.coms-ask-trigger')).toBeHidden()
  const ask = await page.getByRole('button', { name: '질문하기' }).boundingBox()
  for (const link of await page.locator('.tmh-actions a').all()) {
    const box = await link.boundingBox()
    expect(box.y, 'the question button is in the top bar').toBeGreaterThanOrEqual(ask.y + ask.height)
  }
})

test('the site layout decides which folder comes first', async ({ page }) => {
  await openHome(page, { lead: 'works' })
  await expect(page.locator('.tmh-dirs section').first()).toHaveAttribute('id', 'projects')
})

for (const member of [false, true]) {
  test(`the works layout shows the circuit photo and still fits a desktop (${member ? 'member' : 'guest'})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openHome(page, { lead: 'works', member })
    const photo = page.getByRole('img', { name: /회로 Lab에서 아두이노/ })
    await expect(photo).toBeInViewport({ ratio: 1 })
    expect(await photo.evaluate((image) => image.decode().then(() => image.naturalWidth))).toBeGreaterThan(0)
    const foot = await page.locator('.tmh-win').boundingBox()
    expect(foot.y + foot.height).toBeLessThanOrEqual(900)
  })
}

test('the date of the activity does not end under the question button on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openHome(page, { timeline: happening('종강총회', -3, 'DONE') })
  const note = await page.locator('main [data-id="event"] small').boundingBox()
  expect(note.x + note.width).toBeLessThanOrEqual((await page.locator('.coms-ask-trigger').boundingBox()).x)
})
