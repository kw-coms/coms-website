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
// Every work of the wall that is on the screen shows its picture. The columns are cut off at the edges, so not all of them are.
const drawn = (page) => expect.poll(() => wall(page).locator('ul img').evaluateAll((all) => {
  const seen = all.filter((el) => { const r = el.getBoundingClientRect(); return r.bottom > 60 && r.top < innerHeight - 20 && r.right > 20 && r.left < innerWidth - 20 })
  return seen.length > 3 && seen.every((el) => el.complete && el.naturalWidth > 0)
})).toBe(true)
// The first screen is held for 70% of the window's height while the name settles into its place.
const settle = async (page) => {
  await page.evaluate(() => window.scrollTo({ top: innerHeight * 0.7, behavior: 'instant' }))
  await expect.poll(() => page.locator('.works-front').evaluate((el) => el.style.getPropertyValue('--settle-work'))).toBe('1.0000')
}
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

test.beforeEach(async ({ page }) => {
  await mockOptionalApis(page)
  await page.addInitScript(() => window.sessionStorage.setItem('coms.intro.played:v1', '1'))
})

test('the wall keeps moving under the pointer, names a work and brings it to the front', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await withWorks(page, 8)
  await page.goto('/')
  await drawn(page)
  await expect(page.getByRole('heading', { level: 1 })).toBeInViewport()

  // Beside the front work, where the wall shows.
  await page.mouse.move(1375, 500)
  const before = await lift(page)
  await expect.poll(() => lift(page)).not.toBe(before)
  // The pointer rests while the works pass under it: the name is always that of the work under the pointer.
  await expect(wall(page).locator('.is-named span')).toHaveCSS('opacity', '1')
  await page.locator('.works-wall ul').evaluateAll((all) => all.forEach((el) => el.getAnimations().forEach((move) => { move.currentTime += 14_000 })))
  await expect.poll(() => page.evaluate(() => {
    const under = document.elementFromPoint(1375, 500)?.closest('.works-wall ul button') ?? null
    return under === document.querySelector('.works-wall .is-named')
  })).toBe(true)

  // Half the height of every column is one full round, whatever number of works it holds.
  expect(await wall(page).locator('ul').evaluateAll((all) => all.map((el) => {
    const half = el.children[el.children.length / 2].offsetTop - el.children[0].offsetTop
    return Math.abs(half - (el.offsetHeight / 2 + 9)) <= 1
  }))).toEqual([true, true, true])
  expect(await sideways(page)).toBe(0)

  // Wait for a work under the pointer (it may be over the space between two), then take it to the front.
  await expect(wall(page).locator('.is-named')).toHaveCount(1, { timeout: 8000 })
  const taken = await page.evaluate(() => {
    const work = document.elementFromPoint(1375, 500).closest('.works-wall ul button')
    work.click()
    return work.querySelector('span').firstChild.textContent
  })
  const front = page.getByRole('region', { name: '부원 작품' })
  await expect(front.locator('strong')).toHaveText(taken)
  // Picked on the first screen, where only the top of the front work shows: the page goes down to where it stands whole.
  await expect(front).toBeInViewport({ ratio: 1 })
  await expect(page).toHaveURL(/\/$/)
  await expect(front.getByRole('link', { name: `${taken} 열어 보기` })).toHaveAttribute('href', `https://example.com/${taken.split(' ')[1]}`)
  await front.getByRole('link', { name: `${taken} 자세히 보기` }).click()
  await expect(page).toHaveURL(new RegExp(`/apps/${taken.split(' ')[1]}$`))
})

test('the front work changes by itself, but not under the pointer and not after the stop button', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.clock.install()
  await withWorks(page, 8)
  await page.goto('/')
  const title = page.locator('.works-front strong')
  const first = await title.textContent()
  await page.clock.runFor(7100)
  await expect(title).not.toHaveText(first)

  await page.locator('.works-front').hover()
  const held = await title.textContent()
  await page.clock.runFor(15_000)
  await expect(title).toHaveText(held)

  // The keyboard is on a link: a pointer that only passes over does not let the work change under it.
  const more = page.locator('.works-front__more')
  await more.focus()
  await page.mouse.move(200, 850)
  await page.clock.runFor(15_000)
  await expect(title).toHaveText(held)
  await expect(more).toBeFocused()
  // And the other way round: the keyboard goes on while the pointer rests on the work.
  await page.locator('.works-front').hover()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: '작품 움직임 멈추기' })).toBeFocused()
  await page.clock.runFor(15_000)
  await expect(title).toHaveText(held)

  await page.mouse.move(200, 850)
  await page.getByRole('button', { name: '작품 움직임 멈추기' }).click()
  await page.clock.runFor(15_000)
  await expect(title).toHaveText(held)
})

test('the club name fills the first screen and settles beside the front work', async ({ page }) => {
  let answer
  const asked = new Promise((resolve) => { answer = resolve })
  await withWorks(page, 9)
  await page.route('**/api/club-projects', async (route) => { await asked; await route.fulfill({ json: works(9) }) })
  const box = (selector) => page.locator(selector).boundingBox()
  for (const [width, height] of [[900, 700], [1440, 900], [2056, 1169]]) {
    await page.setViewportSize({ width, height })
    await page.goto('/')
    // It is big before the works have come, and does not move when they do.
    await expect.poll(async () => (await box('.compact-home__mark')).width, `${width} name`).toBeGreaterThan(width * 0.7)
    const name = await box('.compact-home__mark')
    answer()
    await expect(page.locator('.works-front')).toBeVisible()
    const start = await box('.compact-home__mark')
    expect(Math.abs(start.width - name.width) + Math.abs(start.y - name.y), `${width} jump`).toBeLessThan(2)
    expect((await box('.works-front')).y, `${width} work comes from below`).toBeGreaterThan(start.y + start.height * 0.8)

    await settle(page)
    const small = await box('.compact-home__mark')
    const card = await box('.works-front')
    expect(small.x + small.width, `${width} beside`).toBeLessThan(card.x)
    expect(card.y >= 44 && card.y + card.height <= height, `${width} whole work`).toBe(true)
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
    await expect.poll(async () => Math.round((await box('.compact-home__mark')).width), `${width} back`).toBe(Math.round(start.width))
  }
})

test('the first screen follows the window when only its width changes', async ({ page }) => {
  await withWorks(page, 9)
  await page.setViewportSize({ width: 2056, height: 1000 })
  await page.goto('/')
  await expect(page.locator('.works-front')).toBeVisible()
  for (const width of [1440, 1000, 2056]) {
    await page.setViewportSize({ width, height: 1000 })
    await expect.poll(() => page.locator('.compact-home__mark').evaluate((el) => {
      const name = el.getBoundingClientRect(), words = document.getElementById('recruit').getBoundingClientRect(), page = document.documentElement.clientWidth
      return name.left > 0 && name.right < page && name.width > page * 0.6 && words.left > 0
    }), `${width}`).toBe(true)
  }
})

test('a link to the recruit block shows it whole on the first screen', async ({ page }) => {
  await withWorks(page, 9)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/#recruit')
  await expect(page.locator('.works-front')).toBeVisible()
  await expect(page.locator('#recruit')).toBeInViewport({ ratio: 1 })
  await expect(page.locator('.compact-home__mark')).toBeInViewport({ ratio: 1 })
})

test('a name too long for one line stays an ordinary heading', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await withWorks(page, 9)
  await page.route('**/api/site-settings', (route) => route.fulfill({ json: { homeHeroTitle: '광운대학교 컴퓨터 학술동아리' } }))
  await page.goto('/')
  await expect(page.locator('.works-front')).toBeVisible()
  const title = page.getByRole('heading', { level: 1 })
  await expect(title).toHaveText('광운대학교 컴퓨터 학술동아리')
  await expect(page.locator('.is-big')).toHaveCount(0)
  const words = await title.boundingBox()
  expect(words.x + words.width).toBeLessThan((await page.locator('.works-front').boundingBox()).x)
  expect(await sideways(page)).toBe(0)
})

test('the keyboard brings the front work into view', async ({ page }) => {
  await withWorks(page, 9)
  for (const [width, height] of [[1280, 640], [1440, 900]]) {
    await page.setViewportSize({ width, height })
    await page.goto('/')
    await page.getByRole('link', { name: '모집 공지', exact: true }).first().focus()
    await page.keyboard.press('Tab')
    await page.keyboard.press('Tab')
    const more = page.locator('.works-front__more')
    await expect(more).toBeFocused()
    await expect(more, `${width}x${height}`).toBeInViewport({ ratio: 1 })
  }
})

test('the front work leaves the words, the stop button and the question button free', async ({ page }) => {
  await withWorks(page, 9)
  const sizes = [[900, 700], [1100, 620], [1280, 640], [1440, 900], [2056, 1169]]
  for (const [i, [width, height]] of [...sizes, ...sizes].entries()) {
    // The second round is a member's home, with the next schedule and the latest notice in place of the recruit links.
    if (i === sizes.length) {
      await mockAdminApis(page)
      await withWorks(page, 9)
    }
    await page.setViewportSize({ width, height })
    await page.goto('/')
    await expect(page.locator('.works-front')).toBeVisible()
    expect((await page.locator('.works-front p').boundingBox()).width, `${width}x${height} title`).toBeGreaterThan(90)
    const meets = () => page.evaluate(() => {
      const box = (el) => el.getBoundingClientRect()
      const text = (el) => { const range = document.createRange(); range.selectNodeContents(el); return range.getBoundingClientRect() }
      const front = box(document.querySelector('.works-front'))
      const others = [...document.querySelectorAll('.compact-home__intro h1, .compact-home__intro p, .compact-home__intro a')].map((el) => [el.textContent, text(el)])
      others.push(['stop', box(document.querySelector('.works-wall > button'))])
      return others.filter(([, r]) => r.left < front.right && r.right > front.left && r.top < front.bottom && r.bottom > front.top).map(([name]) => name)
    })
    expect(await meets(), `${width}x${height} at the start`).toEqual([])
    expect(await sideways(page), `${width}x${height} at the start`).toBe(0)
    await settle(page)
    const card = await page.locator('.works-front').boundingBox()
    const band = await wall(page).boundingBox()
    expect(card.width - (await page.locator('.works-front img.is-on').boundingBox()).width, `${width}x${height} picture`).toBeLessThanOrEqual(2)
    expect(card.y >= band.y && card.y + card.height <= band.y + band.height, `${width}x${height} inside the wall`).toBe(true)
    expect(await meets(), `${width}x${height}`).toEqual([])
    const ask = await page.getByRole('button', { name: /질문하기/ }).first().boundingBox()
    for (const link of await page.locator('.works-front > div a').all()) {
      const r = await link.boundingBox()
      expect(r.x + r.width <= ask.x || r.y + r.height <= ask.y, `${width}x${height} question button`).toBe(true)
    }
    expect(await sideways(page), `${width}x${height}`).toBe(0)
  }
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
  // Only the front work's two links lie between the words and the stop button, none of the moving copies.
  const front = page.getByRole('region', { name: '부원 작품' })
  for (const name of [/열어 보기$/, /자세히 보기$/]) {
    await page.keyboard.press('Tab')
    await expect(front.getByRole('link', { name })).toBeFocused()
  }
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

test('a member finds the latest notice on the first screen, once, and the learning links below it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await mockAdminApis(page)
  await withWorks(page, 9)
  await page.goto('/')
  await drawn(page)
  const notice = page.locator('.compact-home').getByRole('link', { name: /최근 공지|최근 동아리 공지/ })
  await expect(notice).toHaveCount(1)
  await expect(notice).toBeInViewport({ ratio: 1 })
  await expect(page.locator('.compact-home').getByRole('link', { name: '지원하기', exact: true })).toHaveCount(0)
  await page.getByRole('list', { name: '배움과 실습' }).scrollIntoViewIfNeeded()
  await expect(page.getByRole('list', { name: '배움과 실습' })).toBeInViewport({ ratio: 1 })
})

test('a sign-in answered after the works puts the notice under the club line, not on it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await mockAdminApis(page)
  await withWorks(page, 9)
  let answer
  const asked = new Promise((resolve) => { answer = resolve })
  await page.route('**/api/auth/me', async (route) => { await asked; await route.fallback() })
  await page.goto('/')
  await expect(page.locator('.works-front')).toBeVisible()
  await expect(page.locator('.compact-home__today')).toHaveCount(0)
  answer()
  await expect(page.locator('.compact-home__today')).toBeVisible()
  await expect.poll(() => page.evaluate(() => {
    const line = document.querySelector('.compact-home__intro > p').getBoundingClientRect(), today = document.querySelector('.compact-home__today').getBoundingClientRect()
    return Math.round(today.top - line.bottom) === 26 && today.bottom < innerHeight
  })).toBe(true)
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
    await drawn(page)
    const at = await lift(page)
    await page.waitForTimeout(300)
    expect(await lift(page)).toBe(at)
    await expect(wall(page).getByRole('button')).toHaveCount(0)
    // Nothing is tied to scrolling either: the name and the whole front work stand in their places at once.
    await expect(page.locator('.is-big')).toHaveCount(0)
    await expect(page.locator('.works-front')).toBeInViewport({ ratio: 1 })
    await expect(page.getByRole('region', { name: '부원 작품' }).getByRole('link', { name: /자세히 보기$/ })).toBeVisible()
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
