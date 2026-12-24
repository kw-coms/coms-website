import { expect, test } from '@playwright/test'
import { mockActivityTimeline, mockAdminApis, mockOptionalApis, signInHint } from './visualSupport.js'

// The dev server has no /member-media files (nginx serves them to signed-in members only), so members get a tiny 800x1 image (a w-descriptor srcset scales naturalWidth, a 1x1 would read as 0 wide).
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAyAAAAABCAAAAAADA5W6AAAAEElEQVR4nGNoGAWjYBTgBADvwJAQO9LiUwAAAABJRU5ErkJggg==', 'base64')
const PHOTO_COUNT = 13

async function signInAsMember(page) {
  await mockAdminApis(page)
  await mockActivityTimeline(page)
  await page.route('**/member-media/**', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }))
}

test.describe('/activities timeline, guest', () => {
  test('shows one sign-in line instead of empty photo frames and requests no photo', async ({ page }) => {
    const photoRequests = []
    page.on('request', (request) => { if (request.url().includes('/member-media/')) photoRequests.push(request.url()) })
    await mockOptionalApis(page)
    await page.goto('/activities')
    const timeline = page.locator('#timeline')
    await expect(timeline.getByText('로그인하면 활동 사진을 볼 수 있어요')).toHaveCount(1)
    await expect(timeline.getByText('로그인하면 활동 사진을 볼 수 있어요').first()).toBeVisible()
    await expect(page.locator('img[src*="member-media"]')).toHaveCount(0)
    await expect(page.locator('[srcset*="member-media"]')).toHaveCount(0)
    await expect(timeline.locator('.act-photo, .act-photo-locked')).toHaveCount(0)
    await expect(page.getByRole('dialog', { name: '활동 사진 크게 보기' })).toBeHidden()
    expect(photoRequests).toEqual([])
  })

  test('the placeholder links to /login', async ({ page }) => {
    await mockOptionalApis(page)
    await page.goto('/activities')
    const link = page.getByTestId('act-photo-notice').getByRole('link', { name: '로그인' })
    await link.scrollIntoViewIfNeeded()
    await link.click()
    await expect(page).toHaveURL(/\/login$/)
  })
})

test('/activities puts the first record above the explanation for a guest', async ({ page }) => {
  await page.goto('/activities')
  const record = await page.locator('#timeline .act-card').first().boundingBox()
  const story = await page.getByRole('heading', { name: '배움이 매주 쌓이고, 서로에게 남습니다.' }).boundingBox()
  expect(record.y).toBeLessThan(story.y)
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
})

test.describe('/activities timeline', () => {
  test.beforeEach(async ({ page }) => {
    await signInAsMember(page)
  })

  test('renders the semester sections, loads every photo and has alt text', async ({ page }) => {
    await page.goto('/activities')
    const timeline = page.locator('#timeline')
    for (const name of ['2026 1학기', '2026 여름방학 소모임', '2026 2학기', '예정']) {
      await expect(timeline.getByRole('heading', { level: 3, name })).toBeVisible()
    }
    await expect(timeline.getByRole('heading', { name: /57주년 COM’s 창립제/ })).toBeVisible()
    await expect(timeline.getByRole('heading', { name: /COM’s 해커톤 2026/ })).toBeVisible()
    await expect(timeline.getByRole('link', { name: /지원 안내 보기/ })).toHaveAttribute('href', '/recruit')

    const images = timeline.locator('img')
    await expect(images).toHaveCount(PHOTO_COUNT)
    await expect(page.locator('.act-photo-locked')).toHaveCount(0)
    const count = await images.count()
    expect(count).toBeGreaterThanOrEqual(12)
    for (let i = 0; i < count; i += 1) {
      const img = images.nth(i)
      await img.scrollIntoViewIfNeeded()
      expect((await img.getAttribute('alt')) ?? '').not.toBe('')
      await expect.poll(() => img.evaluate((el) => el.complete && el.naturalWidth > 0), { message: `image ${i} loads` }).toBe(true)
    }
  })

  test('lightbox opens, steps and closes with Esc, returning focus', async ({ page }) => {
    await page.goto('/activities')
    // The lightbox trigger is a button. While the login check runs, every photo is the locked placeholder (a div) and is then
    // replaced, so a locator on the first .act-photo can resolve to a placeholder that goes away.
    const trigger = page.locator('#timeline button.act-photo').first()
    await trigger.scrollIntoViewIfNeeded()
    await trigger.focus()
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog', { name: '활동 사진 크게 보기' })
    await expect(dialog).toBeVisible()
    await expect(dialog.locator('img')).toHaveAttribute('alt', /.+/)
    await expect(dialog.getByText('1 / ')).toBeVisible()
    await page.keyboard.press('ArrowRight')
    await expect(dialog.getByText('2 / ')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(trigger).toBeFocused()
  })

  test('has no horizontal overflow at 390', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/activities')
    await expect(page.locator('#timeline')).toBeVisible()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBeLessThanOrEqual(1)
  })

  test('mobile activity anchors clear the fixed bar', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.route('**/api/club-activities/timeline', (route) => route.fulfill({ json: [
      { id: 101, kind: 'ACTIVITY', title: '진행 중 세미나', resolvedStatus: 'LIVE', eventDate: '2026-11-24', timelineTerm: '2026 2학기' },
      { id: 102, kind: 'ACTIVITY', title: '예정 세미나', resolvedStatus: 'CONFIRMED', eventDate: '2026-12-01', timelineTerm: '2026 2학기' },
    ] }))
    await page.goto('/activities#act-upcoming')
    const bar = page.locator('header .apple-topbar')
    const upcoming = page.locator('#act-upcoming-title')
    await expect(upcoming).toBeVisible()
    await expect.poll(async () => (await upcoming.boundingBox())?.y ?? -1).toBeGreaterThan((await bar.boundingBox()).y + (await bar.boundingBox()).height)

    await page.locator('#act-upcoming .act-recruit-link[href="#act-db-101"]').click()
    await expect(page).toHaveURL(/#act-db-101$/)
    const liveTitle = page.locator('#act-db-101 .act-card-title')
    await expect.poll(async () => (await liveTitle.boundingBox())?.y ?? -1).toBeGreaterThan((await bar.boundingBox()).y + (await bar.boundingBox()).height)
  })

  // The hackathon status and progress come from the clock, not from stored text.
  const hackathonAt = [
    ['before the opening', '2026-11-08T17:00:00+09:00', '예정', '0'],
    ['mid-run', '2026-11-11T23:00:00+09:00', '진행 중', '77'],
    ['after the deadline', '2026-11-15T05:00:00+09:00', '완료', '154'],
  ]
  for (const [label, at, badge, elapsed] of hackathonAt) {
    test(`hackathon is ${badge} ${label}`, async ({ page }) => {
      await page.clock.setFixedTime(new Date(at))
      await page.goto('/activities')
      const card = page.locator('#timeline .act-live')
      await expect(card.locator('.act-status')).toHaveText(badge)
      const bar = card.getByRole('progressbar', { name: '해커톤 경과 시간' })
      await expect(bar).toHaveAttribute('aria-valuenow', elapsed)
      await expect(bar).toHaveAttribute('aria-valuemax', '154')
    })
  }
})

test.describe('/about numbers and photos', () => {
  const ABOUT_PHOTO_COUNT = 4

  test('guest sees the numbers and one sign-in line instead of empty frames, and requests no photo', async ({ page }) => {
    const photoRequests = []
    page.on('request', (request) => { if (request.url().includes('/member-media/')) photoRequests.push(request.url()) })
    await mockOptionalApis(page)
    await page.goto('/about')
    const numbers = page.getByRole('region', { name: '숫자로 보는 COM’s' })
    await expect(numbers.getByText('1969년')).toBeVisible()
    await expect(numbers.locator('dd')).toHaveCount(4)
    const photos = page.getByRole('region', { name: '2026년 활동 사진' })
    await expect(photos.locator('.about-story__photo')).toHaveCount(0)
    await expect(photos.locator('img')).toHaveCount(0)
    await expect(page.getByTestId('about-photo-notice').getByRole('link', { name: '로그인' })).toBeVisible()
    expect(photoRequests).toEqual([])
  })

  test('requests no photo while the session is still being checked', async ({ page }) => {
    const photoRequests = []
    page.on('request', (request) => { if (request.url().includes('/member-media/')) photoRequests.push(request.url()) })
    await mockOptionalApis(page)
    await signInHint(page)
    // /me never answers, so auth stays loading: user is null but the guest notice is not shown yet.
    await page.route('**/api/auth/me', () => {})
    await page.goto('/about')
    const photos = page.getByRole('region', { name: '2026년 활동 사진' })
    await expect(photos.locator('.about-story__photo')).toHaveCount(ABOUT_PHOTO_COUNT)
    await expect(photos.locator('img')).toHaveCount(0)
    await expect(page.getByTestId('about-photo-notice')).toHaveCount(0)
    expect(photoRequests).toEqual([])
  })

  test('member sees the photos with alt text', async ({ page }) => {
    await signInAsMember(page)
    await page.goto('/about')
    const photos = page.getByRole('region', { name: '2026년 활동 사진' })
    const images = photos.locator('img')
    await expect(images).toHaveCount(ABOUT_PHOTO_COUNT)
    await expect(page.getByTestId('about-photo-notice')).toHaveCount(0)
    for (let i = 0; i < ABOUT_PHOTO_COUNT; i += 1) {
      const img = images.nth(i)
      await expect(img).toHaveAttribute('alt', /.+/)
      await img.scrollIntoViewIfNeeded()
      await expect.poll(() => img.evaluate((el) => el.complete && el.naturalWidth > 0), { message: `image ${i} loads` }).toBe(true)
    }
    await expect(photos.getByRole('link', { name: /활동 전체 보기/ })).toHaveAttribute('href', '/activities#timeline')
  })
})
