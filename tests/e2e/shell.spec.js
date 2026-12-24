import { expect, test } from '@playwright/test'
import { mockActivityTimeline, mockAdminApis, mockOptionalApis } from './visualSupport.js'
import { doneEvent, summary } from '../hackathonFixture.mjs'

test.beforeEach(async ({ page }) => {
  await mockOptionalApis(page)
})

test.describe('mobile tap targets', () => {
  test.use({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', serviceWorkers: 'block' })

  const surfaces = [
    ['/', '.compact-home a'],
    ['/signup', '#main-content .apple-action-secondary, #main-content form button, #main-content form input:not([type="hidden"])'],
    ['/hackathon', '.hackathon-card'],
    ['/sponsors', 'a[href="https://example.com/sponsor"], a[href="https://example.com/contact"], a[href="mailto:sponsors@example.com"]'],
    ['/activities', '.section-tabs a, .apple-detail-home-button, .act-guest-note a, .act-jump a, .act-recruit-link'],
  ]

  for (const [path, selector] of surfaces) {
    test(`${path} controls are at least 44 by 44 at 390px`, async ({ page }) => {
      await mockActivityTimeline(page)
      await page.route('**/api/site-settings', (route) => route.fulfill({ json: {} }))
      await page.route('**/api/hackathon/events', (route) => route.fulfill({ json: [summary(doneEvent)] }))
      await page.route('**/api/sponsors/page', (route) => route.fulfill({ json: {
        settings: { howToSection: { contactLink: 'https://example.com/contact', contactEmail: 'sponsors@example.com' } },
      } }))
      if (path === '/sponsors') {
        await mockAdminApis(page)
        await page.route('**/api/sponsors', (route) => route.fulfill({ json: [{
          id: 1, name: '후원', sponsors: [{ id: 1, name: '테스트 후원자', linkUrl: 'https://example.com/sponsor', anonymous: false }],
        }] }))
      }
      await page.goto(path)

      const skip = page.getByRole('link', { name: '본문으로 건너뛰기' })
      await skip.focus()
      await expect(skip).toBeInViewport()
      const targets = page.locator(`${selector}, .coms-skip-link, .coms-quick-open, .apple-global-nav-menu, .coms-footer-link`)
      await expect(page.locator(selector).first()).toBeVisible()
      if (path === '/sponsors') await expect(page.locator(selector)).toHaveCount(3)
      const tooSmall = await targets.evaluateAll((nodes) => nodes.flatMap((node) => {
        const { width, height } = node.getBoundingClientRect()
        if (!width || !height || (width >= 44 && height >= 44)) return []
        return [`${node.textContent.trim() || node.getAttribute('aria-label') || node.id}: ${width}×${height}`]
      }))
      expect(tooSmall).toEqual([])
    })
  }

  test('맨 위로 joins the Tab order only once it shows, so focus never lands on a transparent button', async ({ page }) => {
    await mockActivityTimeline(page)
    await page.route('**/api/site-settings', (route) => route.fulfill({ json: {} }))
    await page.goto('/activities')
    const top = page.locator('.coms-to-top')
    await expect(top).toHaveAttribute('tabindex', '-1')
    for (let press = 0; press < 3; press += 1) {
      await page.keyboard.press('Tab')
      await expect(top).not.toBeFocused()
    }
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    await expect(page.locator('.coms-to-top.is-visible')).toBeVisible()
    await expect(top).not.toHaveAttribute('tabindex', '-1')
    await top.focus()
    await expect(top).toBeFocused()
    // Pressing it scrolls up and hides it: focus must not stay on the now transparent, aria-hidden button.
    await page.keyboard.press('Enter')
    await expect(top).toHaveAttribute('tabindex', '-1')
    await expect(top).not.toBeFocused()
  })

  test('the last activities card can scroll above both floating buttons', async ({ page }) => {
    await mockActivityTimeline(page)
    await page.route('**/api/site-settings', (route) => route.fulfill({ json: {} }))
    await page.goto('/activities')
    const main = page.locator('.activities-page main')
    const card = main.locator('.coms-checklist li').last()
    await expect(card).toBeVisible()
    await main.evaluate((node) => window.scrollBy(0, node.getBoundingClientRect().bottom - window.innerHeight))
    await expect(page.locator('.coms-to-top.is-visible')).toBeVisible()
    await expect(page.getByRole('button', { name: '질문하기' })).toBeVisible()
    await expect.poll(() => card.evaluate((node) => {
      const top = document.querySelector('.coms-to-top.is-visible')
      const chat = document.querySelector('.coms-ask-trigger')
      return node.getBoundingClientRect().bottom <= Math.min(top.getBoundingClientRect().top, chat.getBoundingClientRect().top)
    })).toBe(true)
  })
})

test('the first mobile visit opens recruitment and the daily challenge from the overview', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')

  const overview = page.locator('.compact-home')
  const apply = overview.getByRole('link', { name: '지원하기', exact: true })
  await expect(overview.getByRole('heading', { level: 1 })).toBeInViewport()
  await expect(apply).toBeInViewport()
  await expect(page.locator('[data-coms-intro]')).toHaveCount(0)
  expect(await page.evaluate(() => sessionStorage.getItem('coms.intro.played:v1'))).toBeNull()
  await apply.click()
  await expect(page).toHaveURL(/\/recruit$/)
  await page.goBack()

  await overview.getByRole('link', { name: /오늘의 문제/ }).click()
  await expect(page).toHaveURL(/\/study\/algorithms#daily-challenge$/)
  await expect(page.locator('#daily-challenge').getByRole('heading', { name: '오늘의 문제' })).toBeInViewport()
})

test('the home schedule shortcut opens this week’s application deadlines on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.clock.setFixedTime(new Date('2026-12-06T10:00:00+09:00'))
  const details = { category: 'CONTEST', sourceName: '예시 기관', publishedAt: '2026-12-05T10:00:00+09:00' }
  await page.route('**/api/opportunities', (route) => route.fulfill({ json: [
    { ...details, id: 1, title: '행사는 나중에 열리는 대회', sourceUrl: 'https://example.com/later', applicationEnd: '2026-12-08', eventStart: '2027-01-05' },
    { ...details, id: 2, title: '내일 열리는 행사', sourceUrl: 'https://example.com/tomorrow', applicationEnd: null, eventStart: '2026-12-07' },
  ] }))
  await page.goto('/')

  await page.getByRole('navigation', { name: '지금 둘러보기' }).getByRole('link', { name: /외부 일정/ }).click()
  await expect(page).toHaveURL((url) => url.pathname === '/opportunities' &&
    url.searchParams.get('sort') === 'deadline' && url.searchParams.get('deadline') === 'week')
  await expect(page.getByRole('combobox', { name: '정렬' })).toHaveValue('deadline')
  await expect(page.locator('main ul > li > h3')).toHaveText(['행사는 나중에 열리는 대회'])
})

test('the shortest mobile home shows learning, Lab and member works without an extra menu step', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto('/')
  const learning = page.getByRole('list', { name: '배움과 실습' })
  for (const [name, href] of [
    [/스터디 자료/, '/study'], [/오늘의 문제/, '/study/algorithms#daily-challenge'],
    [/회로 Lab/, '/lab/'], [/부원 작품/, '/apps'],
  ]) {
    const entry = learning.getByRole('link', { name })
    await expect(entry).toHaveAttribute('href', href)
    await expect(entry).toBeInViewport({ ratio: 1 })
  }
  await expect(page.locator('.compact-home').getByRole('link', { name: '지원하기', exact: true })).toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
})

test('a mobile work gallery shows a full-width cover and the other screenshots without sideways scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  const images = [1, 2, 3].map(id => ({ id, url: `/api/club-projects/42/images/${id}` }))
  await page.route('**/api/club-projects/42', route => route.fulfill({ json: { id: 42, title: '회로 실습 기록', images } }))
  await page.route('**/api/club-projects/42/images/*', route => route.fulfill({ path: 'public/og-image.jpg', contentType: 'image/jpeg' }))
  await page.route('**/api/club-projects/42/comments', route => route.fulfill({ json: [] }))
  await page.goto('/apps/42')
  const gallery = page.getByRole('region', { name: '작품 사진' })
  await expect(gallery.getByRole('link')).toHaveCount(3)
  await expect(gallery.getByRole('link').first()).toHaveAttribute('href', images[0].url)
  const layout = await gallery.evaluate(el => ({
    width: el.clientWidth, scrollWidth: el.scrollWidth,
    imageWidths: [...el.querySelectorAll('img')].map(image => image.getBoundingClientRect().width),
  }))
  expect(layout.scrollWidth).toBeLessThanOrEqual(layout.width)
  expect(layout.imageWidths[0]).toBeGreaterThan(layout.imageWidths[1] * 2)
  await expect(gallery.getByRole('img').first()).toHaveCSS('object-fit', 'contain')
})

test('/projects shows the works first, through loading, empty and error', async ({ page }) => {
  let reply = { status: 500, json: { message: '실패' } }
  let release
  const held = new Promise((resolve) => { release = resolve })
  await page.route('**/api/club-projects', async (route) => { await held; await route.fulfill(reply) })
  await page.goto('/projects')
  const main = page.locator('.projects-page main')
  await expect(main.getByRole('status').filter({ hasText: '작품을 불러오는 중' })).toBeVisible()
  release()
  await expect(main.getByRole('alert')).toContainText('작품을 불러오지 못했습니다.')
  reply = { json: [] }
  await main.getByRole('button', { name: '다시 불러오기' }).click()
  await expect(main.getByText('등록된 작품이 아직 없습니다.')).toBeVisible()
  await expect(main.getByRole('link', { name: '작품 모두 보기' })).toHaveAttribute('href', '/apps')
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
  const works = await main.getByRole('heading', { level: 1 }).boundingBox()
  const story = await main.getByRole('heading', { name: '아이디어를 실제 서비스와 제작물로.' }).boundingBox()
  expect(works.y).toBeLessThan(story.y)
})

const headers = [
  ['/about', '함께 배우고, 바로 만듭니다.'],
  ['/activities', '활동'],
  ['/projects', '프로젝트'],
  ['/apps', '작품'],
  ['/study', '스터디 자료'],
  ['/study/c', 'C 기초', 'C 기초'],
  ['/signup', "COM's 회원가입"],
  ['/recruit', "COM's 지원하기"],
  ['/recruit-notice', "COM's 모집 공지"],
]

test('inner pages keep one original h1 and no route label', async ({ page }) => {
  for (const [path, title, crumb] of headers) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
    await expect(page.getByRole('heading', { level: 1, name: title, exact: true })).toBeVisible()
    // only lesson files still carry their own crumb
    if (crumb) await expect(page.locator('.page-crumb')).toHaveText(`COM'S / ${crumb}`)
    else await expect(page.locator('.page-crumb')).toHaveCount(0)
    await expect(page.locator('h1')).toHaveClass(/cine-lines/)
    await expect(page.locator('h1')).toHaveCSS('font-weight', '700')
  }
})

for (const width of [1440, 390]) for (const theme of ['light', 'dark']) for (const mode of ['full', 'lite', 'reduce']) {
  test(`${width}px ${theme} ${mode}: headers and footer remain readable without overflow`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.emulateMedia({ reducedMotion: mode === 'reduce' ? 'reduce' : 'no-preference' })
    await page.addInitScript(({ theme, mode }) => {
      localStorage.setItem('kwcoms-theme-mode:v2', theme)
      localStorage.setItem('kwcoms-perf-mode:v1', mode === 'lite' ? 'lite' : 'full')
    }, { theme, mode })
    for (const path of ['/activities', '/apps', '/study']) {
      await page.goto(path)
      const title = page.locator('h1')
      await expect(title).toBeVisible()
      await expect(title.locator('.cine-m > span')).toHaveCSS('transform', 'none')
      await expect(page.locator('#main-content')).toHaveCSS('transform', 'none')
      if (mode === 'full') {
        await expect(page.locator('#main-content')).toHaveCSS('animation-duration', '0.22s')
        await expect(page.locator('#main-content')).toHaveCSS('animation-fill-mode', 'backwards')
      }
      if (mode !== 'full') await expect(page.locator('#main-content')).toHaveCSS('animation-name', 'none')
      const sitemap = page.getByRole('navigation', { name: '사이트맵' })
      await sitemap.scrollIntoViewIfNeeded()
      await expect(sitemap).toBeVisible()
      const columns = await sitemap.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length)
      // A phone folds the groups into one column of closed rows (see phone-home.spec.js).
      expect(columns).toBe(width === 390 ? 1 : 3)
      await page.locator('.coms-footer-wordmark').scrollIntoViewIfNeeded()
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1)
      const cards = page.locator('.coms-card, .apple-product-panel.app-card, .study-card')
      for (const card of await cards.all()) {
        await expect(card).toHaveCSS('box-shadow', 'none')
        await expect(card).toHaveCSS('border-top-width', '0px')
      }
    }
  })
}

test('a member lesson keeps its original title and the shared reveal', async ({ page }) => {
  await mockAdminApis(page)
  await page.goto('/study/c')
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
  await expect(page.getByRole('heading', { level: 1, name: '처음 배우는 C 언어 변수부터 포인터까지' })).toBeVisible()
  await expect(page.locator('.page-crumb')).toHaveText("COM'S / 스터디 · C 101") // the lesson file's own crumb, with its course code
  await expect(page.locator('h1 .cine-m > span')).toHaveCSS('transform', 'none')
  await expect(page.locator('h1')).toHaveCSS('font-weight', '700')
})

test('editing a notice preserves the changing h1 and does not reveal it twice', async ({ page }) => {
  await mockAdminApis(page)
  await page.goto('/notices')
  await expect(page.getByRole('heading', { level: 1, name: '공지', exact: true })).toBeVisible()
  await expect(page.locator('h1')).toHaveClass(/is-revealed/)
  await page.getByRole('button', { name: '공지 작성', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
  await expect(page.getByRole('heading', { level: 1, name: '공지 작성', exact: true })).toBeVisible()
  await expect(page.locator('h1')).toHaveClass(/is-revealed/)
  await expect(page.locator('.page-crumb')).toHaveCount(0)
})

test('calmer mobile cards retain a visible keyboard focus cue', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockAdminApis(page)
  await page.route('**/api/notices', (route) => route.fulfill({ json: [{ id: 8, title: '공지 포커스 점검', content: '', category: 'GENERAL', createdAt: '2026-11-01T10:00:00' }] }))
  await page.route('**/api/community/posts{,?*}', (route) => route.fulfill({ json: [{ id: 9, title: '게시글 포커스 점검', content: '', category: 'GENERAL', authorName: '작성자', createdAt: '2026-11-01T10:00:00', viewCount: 0, commentCount: 0 }] }))
  for (const [path, selector] of [['/notices', '.notice-mobile-card'], ['/community', '.community-post-card-mobile']]) {
    await page.goto(path)
    const card = page.locator(selector).first()
    await expect(card).toBeVisible()
    await page.keyboard.press('Tab')
    await card.focus()
    await expect(card).toBeFocused()
    await expect(card).toHaveCSS('outline-style', 'solid')
    await expect(card).toHaveCSS('outline-width', '2px')
  }
})
