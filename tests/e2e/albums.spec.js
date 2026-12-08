import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { asMember, mockOptionalApis, signInHint } from './visualSupport.js'

test.use({ reducedMotion: 'reduce' })

const BLOCKING_IMPACTS = ['serious', 'critical']
// A 1x1 JPEG, enough for <img> to load.
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64')

const photo = (id, name) => ({ id, uploaderName: name, createdAt: '2026-11-20T10:00:00', width: 400, height: 300, mine: id === 1 })
const album = { id: 7, title: '가을 MT', description: '가평 1박 2일', activityId: null, publicAlbum: false, photoCount: 3, coverPhotoId: 1, createdAt: '2026-11-20T09:00:00' }
const publicAlbum = { ...album, id: 8, title: '해커톤 현장', publicAlbum: true }
const detail = (canUpload = true, canManage = false) => ({ album, photos: [photo(1, '김가람'), photo(2, '이나래'), photo(3, '박다온')], canUpload, canManage, nextCursor: null })

async function mockAlbums(page, { canUpload = true } = {}) {
  await page.route('**/api/albums/photos/*/*', (route) => route.fulfill({ status: 200, contentType: 'image/jpeg', body: JPEG }))
  await page.route('**/api/albums', (route) => route.fulfill({ status: 200, json: [album, publicAlbum] }))
  await page.route(/\/api\/albums\/7(\?.*)?$/, (route) => route.fulfill({ status: 200, json: detail(canUpload) }))
  await page.route('**/api/permissions/me', (route) => route.fulfill({ status: 200, json: { permissions: [] } }))
}

async function noHorizontalScroll(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
}

async function expectNoBlockingA11y(page) {
  const { violations } = await new AxeBuilder({ page }).analyze()
  expect(violations.filter((v) => BLOCKING_IMPACTS.includes(v.impact))).toEqual([])
}

test('the list shows albums and opens one', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await mockAlbums(page)

  await page.goto('/albums')
  await expect(page.getByRole('heading', { name: '사진첩', level: 1 })).toBeVisible()
  await expect(page.getByRole('link', { name: /가을 MT/ })).toContainText('회원 전용')
  await expect(page.getByRole('link', { name: /해커톤 현장/ })).toContainText('공개')
  await page.getByRole('link', { name: /가을 MT/ }).click()
  await expect(page).toHaveURL(/\/albums\/7$/)
  await expect(page.getByRole('heading', { name: '가을 MT' })).toBeVisible()
})

test('the viewer moves with the arrow keys, closes with Escape and gives focus back', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await mockAlbums(page)

  await page.goto('/albums/7')
  const second = page.getByRole('button', { name: /이나래님이 올린 사진 2 크게 보기/ })
  await second.click()
  const viewer = page.getByRole('dialog')
  await expect(viewer).toContainText('2 / 3')
  await expect(viewer).toContainText('이나래')
  await page.keyboard.press('ArrowRight')
  await expect(viewer).toContainText('3 / 3')
  await expect(page.getByRole('button', { name: '다음 사진' })).toBeDisabled()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await expect(viewer).toContainText('1 / 3')
  await page.keyboard.press('Escape')
  await expect(viewer).toBeHidden()
  await expect(second).toBeFocused()
})

test('swiping moves between photos', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await mockAlbums(page)

  await page.goto('/albums/7')
  await page.getByRole('button', { name: /김가람님이 올린 사진 1/ }).click()
  const viewer = page.getByRole('dialog')
  await viewer.evaluate((node) => {
    const touch = (x) => new Touch({ identifier: 1, target: node, clientX: x, clientY: 200 })
    node.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [touch(300)], changedTouches: [touch(300)] }))
    node.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: [touch(100)] }))
  })
  await expect(viewer).toContainText('2 / 3')
})

test('a regular member uploads several photos and sees what was refused', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await mockAlbums(page)
  let uploaded = 0
  await page.route('**/api/albums/7/photos', async (route) => {
    uploaded = (route.request().postData() || '').split('name="files"').length - 1
    await route.fulfill({ status: 200, json: { uploaded: [photo(4, '홍길동')], rejected: [{ filename: 'b.png', message: '사진을 읽을 수 없습니다.' }] } })
  })

  await page.goto('/albums/7')
  await page.locator('#album-files').setInputFiles([
    { name: 'a.jpg', mimeType: 'image/jpeg', buffer: JPEG },
    { name: 'b.png', mimeType: 'image/png', buffer: JPEG },
    { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('x') },
  ])
  await expect(page.getByText('notes.txt: JPEG와 PNG만 올릴 수 있어요.')).toBeVisible()
  await expect(page.getByText('b.png: 사진을 읽을 수 없습니다.')).toBeVisible()
  expect(uploaded).toBe(2)
})

test('an associate member sees the album but has no upload control', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await mockAlbums(page, { canUpload: false })

  await page.goto('/albums/7')
  await expect(page.getByText('사진은 정회원부터 올릴 수 있어요.')).toBeVisible()
  await expect(page.locator('#album-files')).toHaveCount(0)
})

test('a visitor reads a public album list but is sent to log in for a private album', async ({ page }) => {
  await mockOptionalApis(page)
  await page.route('**/api/albums', (route) => route.fulfill({ status: 200, json: [publicAlbum] }))
  await page.route('**/api/albums/7', (route) => route.fulfill({ status: 404, json: { message: '찾을 수 없습니다.' } }))
  await page.route('**/api/albums/photos/*/*', (route) => route.fulfill({ status: 200, contentType: 'image/jpeg', body: JPEG }))

  await page.goto('/albums')
  await expect(page.getByRole('link', { name: /해커톤 현장/ })).toBeVisible()
  await expect(page.getByRole('link', { name: /가을 MT/ })).toHaveCount(0)
  await page.goto('/albums/7')
  await expect(page.getByText('없거나 정회원만 볼 수 있는 사진첩이에요.')).toBeVisible()
  await expect(page.getByRole('link', { name: '로그인' })).toBeVisible()
})

test('a visitor sees public photos without the uploader name anywhere', async ({ page }) => {
  await mockOptionalApis(page)
  await page.route('**/api/albums/photos/*/*', (route) => route.fulfill({ status: 200, contentType: 'image/jpeg', body: JPEG }))
  await page.route('**/api/albums/8', (route) => route.fulfill({
    status: 200,
    json: { album: publicAlbum, photos: [{ ...photo(1, null), mine: false }, { ...photo(2, null), mine: false }], canUpload: false, canManage: false, nextCursor: null },
  }))

  await page.goto('/albums/8')
  const first = page.getByRole('button', { name: '사진 1 크게 보기' })
  await expect(first).toBeVisible()
  await first.click()
  const viewer = page.getByRole('dialog')
  await expect(viewer.getByRole('img', { name: '사진 1' })).toBeVisible()
  await expect(viewer.locator('.album-viewer-meta')).not.toContainText('님')
  await expect(viewer.locator('.album-viewer-meta')).not.toContainText('·')
})

test('an associate member reads a public album but a private one says it is missing or members only', async ({ page }) => {
  await mockOptionalApis(page)
  await signInHint(page)
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: { id: 6, studentId: '2023000003', name: '준회원', role: 'ASSOCIATE', emailVerified: true } }))
  await page.route('**/api/albums/photos/*/*', (route) => route.fulfill({ status: 200, contentType: 'image/jpeg', body: JPEG }))
  await page.route('**/api/permissions/me', (route) => route.fulfill({ status: 200, json: { permissions: [] } }))
  await page.route('**/api/albums', (route) => route.fulfill({ status: 200, json: [publicAlbum] }))
  await page.route('**/api/albums/8', (route) => route.fulfill({
    status: 200,
    json: { album: publicAlbum, photos: [photo(1, '김가람')], canUpload: false, canManage: false, nextCursor: null },
  }))
  await page.route('**/api/albums/7', (route) => route.fulfill({ status: 404, json: { message: '찾을 수 없습니다.' } }))

  await page.goto('/albums')
  await expect(page.getByText('정회원만 볼 수 있는 사진첩은 보이지 않아요.')).toBeVisible()
  await expect(page.getByText('로그인하면')).toHaveCount(0)

  await page.goto('/albums/8')
  await expect(page.getByRole('button', { name: /김가람님이 올린 사진 1/ })).toBeVisible()
  await expect(page.getByText('사진은 정회원부터 올릴 수 있어요.')).toBeVisible()
  await expect(page.locator('#album-files')).toHaveCount(0)

  await page.goto('/albums/7')
  await expect(page.getByText('없거나 정회원만 볼 수 있는 사진첩이에요.')).toBeVisible()
  await expect(page.getByRole('link', { name: '로그인' })).toHaveCount(0)
})

test('"더 보기" loads the next page of photos', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/api/albums/photos/*/*', (route) => route.fulfill({ status: 200, contentType: 'image/jpeg', body: JPEG }))
  await page.route('**/api/permissions/me', (route) => route.fulfill({ status: 200, json: { permissions: [] } }))
  await page.route(/\/api\/albums\/7(\?.*)?$/, (route) => {
    const next = route.request().url().includes('before=2')
    route.fulfill({
      status: 200,
      json: next
        ? { album, photos: [photo(1, '김가람')], canUpload: true, canManage: false, nextCursor: null }
        : { album, photos: [photo(3, '박다온'), photo(2, '이나래')], canUpload: true, canManage: false, nextCursor: 2 },
    })
  })

  await page.goto('/albums/7')
  await expect(page.getByRole('button', { name: /크게 보기/ })).toHaveCount(2)
  await page.getByRole('button', { name: '더 보기' }).click()
  await expect(page.getByRole('button', { name: /크게 보기/ })).toHaveCount(3)
  await expect(page.getByRole('button', { name: '더 보기' })).toHaveCount(0)
})

test('a later upload batch failing still reports what went up and refreshes the album', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await mockAlbums(page)
  let calls = 0
  let detailLoads = 0
  await page.route(/\/api\/albums\/7(\?.*)?$/, (route) => {
    detailLoads += 1
    route.fulfill({ status: 200, json: detail(true) })
  })
  await page.route('**/api/albums/7/photos', async (route) => {
    calls += 1
    if (calls === 1) await route.fulfill({ status: 200, json: { uploaded: Array.from({ length: 20 }, (_, i) => photo(10 + i, '홍길동')), rejected: [] } })
    else await route.fulfill({ status: 500, json: { message: '서버 오류' } })
  })

  await page.goto('/albums/7')
  await expect(page.getByRole('button', { name: /크게 보기/ })).toHaveCount(3)
  const before = detailLoads
  await page.locator('#album-files').setInputFiles(Array.from({ length: 21 }, (_, i) => ({ name: `p${i}.jpg`, mimeType: 'image/jpeg', buffer: JPEG })))
  await expect(page.getByText(/앞의 20장은 올라갔어요/)).toBeVisible()
  await expect.poll(() => detailLoads).toBeGreaterThan(before)
  await expect(page.locator('#album-files')).toBeEnabled()
})

test.describe('phone width', () => {
  test.use({ viewport: { width: 390, height: 800 } })

  test('list, album and viewer fit 390px and pass axe', async ({ page }) => {
    await mockOptionalApis(page)
    await asMember(page)
    await mockAlbums(page)

    await page.goto('/albums')
    await expect(page.getByRole('link', { name: /가을 MT/ })).toBeVisible()
    await noHorizontalScroll(page)
    await expectNoBlockingA11y(page)

    await page.goto('/albums/7')
    await expect(page.getByRole('button', { name: /크게 보기/ }).first()).toBeVisible()
    await noHorizontalScroll(page)
    await expectNoBlockingA11y(page)

    await page.getByRole('button', { name: /크게 보기/ }).first().click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await noHorizontalScroll(page)
    await expectNoBlockingA11y(page)
  })
})
