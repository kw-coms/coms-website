import { expect, test } from '@playwright/test'
import { asMember, mockAdminApis, mockOptionalApis } from './visualSupport.js'

// What a visitor typed or opened stays with them: Back closes a layer, a failed save keeps the text, leaving asks.
test.use({ reducedMotion: 'reduce', serviceWorkers: 'block' })

const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64')
const question = (page) => page.locator('.coms-confirm-card')
const answer = (page, name) => question(page).getByRole('button', { name, exact: true }).click()

async function albumPage(page) {
  await mockOptionalApis(page)
  await asMember(page)
  const album = { id: 7, title: '가을 MT', description: '가평', activityId: null, publicAlbum: false, photoCount: 3, coverPhotoId: 1, createdAt: '2026-11-20T09:00:00' }
  const photo = (id, uploaderName) => ({ id, uploaderName, createdAt: '2026-11-20T10:00:00', width: 400, height: 300, mine: true })
  await page.route('**/api/permissions/me', (route) => route.fulfill({ json: { permissions: [] } }))
  await page.route('**/api/albums/photos/*/*', (route) => route.fulfill({ contentType: 'image/jpeg', body: JPEG }))
  await page.route('**/api/albums', (route) => route.fulfill({ json: [album] }))
  await page.route(/\/api\/albums\/7(\?.*)?$/, (route) => route.fulfill({ json: { album, photos: [photo(1, '김가람'), photo(2, '이나래'), photo(3, '박다온')], canUpload: true, canManage: true, nextCursor: null } }))
}

test('Back closes the photo and stays in the album; a reload shows the photo again', async ({ page }) => {
  await albumPage(page)
  await page.goto('/albums')
  await page.getByRole('link', { name: /가을 MT/ }).click()
  await page.getByRole('button', { name: /사진 2 크게 보기/ }).click()
  const viewer = page.getByRole('dialog')
  await expect(viewer).toContainText('2 / 3')
  await page.keyboard.press('ArrowRight')
  await expect(viewer).toContainText('3 / 3')
  await page.reload()
  await expect(viewer).toContainText('3 / 3')
  await page.goBack()
  await expect(viewer).toHaveCount(0)
  await expect(page).toHaveURL(/\/albums\/7$/)
  await page.goBack()
  await expect(page).toHaveURL(/\/albums$/)
})

test('the photo covers the whole site, header included, and the album title keeps its line on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await albumPage(page)
  await page.goto('/albums/7')
  // Three controls beside it once left the title one letter wide.
  expect((await page.getByRole('heading', { name: '가을 MT', level: 1 }).boundingBox()).height).toBeLessThan(60)
  await page.getByRole('button', { name: /사진 2 크게 보기/ }).click()
  await page.getByRole('button', { name: '닫기', exact: true }).click({ timeout: 3000 })
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('Escape on a question over a photo closes the question alone, and the page scrolls again after both', async ({ page }) => {
  await albumPage(page)
  await page.goto('/albums/7')
  await page.getByRole('button', { name: /사진 2 크게 보기/ }).click()
  const viewer = page.getByRole('dialog').filter({ hasText: '2 / 3' })
  await viewer.getByRole('button', { name: /삭제|지우기/ }).click()
  await expect(question(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(question(page)).toHaveCount(0)
  await expect(viewer).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(viewer).toHaveCount(0)
  expect(await page.evaluate(() => document.body.style.overflow)).toBe('')
})

const membership = { studentId: '2023000002', name: '홍길동', role: 'LEADER', status: 'APPROVED', joinedAt: '2026-12-01T10:00:00' }
const club = { id: 42, kind: 'CLUB', name: '보드게임 모임', description: '금요일에 모입니다.', topicTags: [], capacity: 8, status: 'ACTIVE', manager: true, leader: true, leaderName: '홍길동', memberCount: 1, joinMode: 'APPROVAL', myMembership: membership }

async function roomPage(page) {
  await mockOptionalApis(page)
  await asMember(page)
  const sent = []
  const server = { fail: false }
  await page.route(/\/api\/study-groups(\?.*)?$/, (route) => route.fulfill({ json: [club] }))
  await page.route('**/api/study-groups/42', (route) => route.fulfill({ json: club }))
  await page.route('**/api/study-groups/42/**', (route) => {
    const request = route.request()
    if (!request.url().endsWith('/notices')) return route.fulfill({ json: [] })
    if (request.method() === 'GET') return route.fulfill({ json: { pinned: [], notices: [], hasMore: false } })
    if (server.fail) return route.fulfill({ status: 503, json: { message: '잠시 뒤에 다시 시도해 주세요.' } })
    sent.push(request.postDataJSON())
    return route.fulfill({ status: 201, json: { id: 1, ...request.postDataJSON() } })
  })
  return { sent, server }
}

test('a notice that could not be posted keeps its text, and the form empties once it is up', async ({ page }) => {
  const { sent, server } = await roomPage(page)
  server.fail = true
  await page.goto('/groups/42?tab=notices')
  await page.getByLabel('제목').fill('이번 주 쉽니다')
  await page.getByLabel('내용').fill('시험 기간이라 쉽니다.')
  await page.getByRole('button', { name: '공지 올리기' }).click()
  await expect(page.getByRole('alert')).toContainText('서버 오류')
  await expect(page.getByLabel('제목')).toHaveValue('이번 주 쉽니다')
  await expect(page.getByLabel('내용')).toHaveValue('시험 기간이라 쉽니다.')
  server.fail = false
  await page.getByRole('button', { name: '공지 올리기' }).click()
  await expect(page.getByLabel('제목')).toHaveValue('')
  expect(sent).toHaveLength(1)
})

test('a half written notice is asked about on a tab, a link, Back and a reload, and not after it is posted', async ({ page }) => {
  const { sent } = await roomPage(page)
  await page.goto('/about')
  await page.goto('/groups/42?tab=notices')
  const title = page.getByLabel('제목')
  await title.fill('이번 주 쉽니다')

  await page.getByRole('tab', { name: '멤버' }).click()
  await answer(page, '계속 작성')
  await expect(title).toHaveValue('이번 주 쉽니다')

  const link = page.locator('footer a[href="/privacy"]').first()
  await link.click()
  await answer(page, '계속 작성')
  await expect(page).toHaveURL(/\/groups\/42\?tab=notices$/)
  await expect(title).toHaveValue('이번 주 쉽니다')

  let warned = 0
  page.on('dialog', (dialog) => { warned += dialog.type() === 'beforeunload' ? 1 : 0; void dialog.accept() })
  await page.reload()
  expect(warned).toBe(1)

  await title.fill('이번 주 쉽니다')
  await page.getByLabel('내용').fill('시험 기간입니다.')
  await page.getByRole('button', { name: '공지 올리기' }).click()
  await expect(title).toHaveValue('')
  expect(sent).toHaveLength(1)
  await link.click()
  await expect(page).toHaveURL(/\/privacy$/)
  await expect(question(page)).toHaveCount(0)
})

test('Back out of a half written notice asks, stays on no and leaves on yes', async ({ page }) => {
  await roomPage(page)
  await page.goto('/groups')
  await page.getByRole('link', { name: /보드게임 모임/ }).first().click()
  await page.getByRole('tab', { name: '공지' }).click()
  const title = page.getByLabel('제목')
  await title.fill('이번 주 쉽니다')
  // Not page.goBack(): it waits for a page change, and there must not be one.
  await page.evaluate(() => window.history.back())
  await answer(page, '계속 작성')
  await expect(page).toHaveURL(/\/groups\/42\?tab=notices$/)
  await expect(title).toHaveValue('이번 주 쉽니다')
  // A Back in the same few milliseconds as the answer counts as that answer; nobody is that fast, the test is.
  await page.waitForTimeout(100)
  // Back on the open question means "stay": the question closes and does not come up again.
  await page.evaluate(() => window.history.back())
  await expect(question(page)).toBeVisible()
  await page.evaluate(() => window.history.back())
  await expect(question(page)).toHaveCount(0)
  await page.waitForTimeout(400)
  await expect(question(page)).toHaveCount(0)
  await expect(page).toHaveURL(/\/groups\/42\?tab=notices$/)
  await expect(title).toHaveValue('이번 주 쉽니다')
  await page.evaluate(() => window.history.back())
  await answer(page, '떠나기')
  await expect(page).toHaveURL(/\/groups$/)
})

test('a logout that failed leaves the half written notice guarded; one that works asks once', async ({ page }) => {
  await roomPage(page)
  let reachable = false
  await page.route('**/api/auth/logout', (route) => reachable ? route.fulfill({ status: 204 }) : route.abort())
  await page.goto('/groups/42?tab=notices')
  const title = page.getByLabel('제목')
  await title.fill('이번 주 쉽니다')
  const logout = page.getByRole('button', { name: '로그아웃' }).first()
  const failed = page.waitForEvent('requestfailed', (request) => request.url().endsWith('/api/auth/logout'))
  await logout.click()
  await answer(page, '떠나기')
  await failed
  await expect(title).toHaveValue('이번 주 쉽니다')
  await page.locator('footer a[href="/privacy"]').first().click()
  await answer(page, '계속 작성')
  await expect(title).toHaveValue('이번 주 쉽니다')
  reachable = true
  await logout.click()
  await answer(page, '떠나기')
  await expect(page).toHaveURL(/:\d+\/$/)
  await expect(question(page)).toHaveCount(0)
})

test('a logout in another tab takes the open question away with the form it was about', async ({ page, context }) => {
  await roomPage(page)
  await page.goto('/groups/42?tab=notices')
  const title = page.getByLabel('제목')
  await title.fill('이번 주 쉽니다')
  await page.locator('footer a[href="/privacy"]').first().click()
  await expect(question(page)).toBeVisible()
  const { id, studentId } = await page.evaluate(() => fetch('/api/auth/me').then((response) => response.json()))
  const other = await context.newPage()
  await other.route('**/api/**', (route) => route.fulfill({ json: [] }))
  await other.goto('/privacy')
  await other.evaluate((ids) => {
    for (const member of ids) { const channel = new BroadcastChannel('coms:auth:logout'); channel.postMessage(String(member)); channel.close() }
  }, [id, studentId].filter((value) => value != null))
  await expect(title).toHaveCount(0)
  await expect(question(page)).toHaveCount(0)
  await expect(page).toHaveURL(/\/groups\/42/)
})

test('the group tab is kept over a reload', async ({ page }) => {
  await roomPage(page)
  await page.goto('/groups/42')
  await page.getByRole('tab', { name: '공지' }).click()
  await page.reload()
  await expect(page.getByRole('tab', { name: '공지' })).toHaveAttribute('aria-selected', 'true')
})

test('Back from a notice returns to the same order, length and place of the list', async ({ page }) => {
  await mockOptionalApis(page)
  const notices = Array.from({ length: 50 }, (_, index) => ({ id: index + 1, title: `공지 ${index + 1}번`, content: '내용', category: 'NOTICE', authorName: '운영진', createdAt: `2026-0${1 + Math.floor(index / 28)}-${String(1 + (index % 28)).padStart(2, '0')}T10:00:00`, viewCount: index, upvotes: 0, pinned: false }))
  await page.route('**/api/notices', (route) => route.fulfill({ json: notices }))
  await page.route(/\/api\/notices\/\d+/, (route) => route.fulfill({ json: notices[Number(route.request().url().match(/notices\/(\d+)/)[1]) - 1] ?? {} }))
  await page.goto('/notices?sort=oldest')
  await page.getByRole('button', { name: /더 보기/ }).click()
  const row = page.getByRole('cell', { name: '공지 35번' })
  await row.scrollIntoViewIfNeeded()
  const before = await page.evaluate(() => window.scrollY)
  expect(before).toBeGreaterThan(300)
  await row.click()
  await expect(page).toHaveURL(/\/notices\/35/)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(50)
  await page.goBack()
  await expect(row).toBeVisible()
  await expect(page).toHaveURL(/sort=oldest/)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before - 60)
})

test('a list that failed to load says so and loads on request, instead of calling itself empty', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  let down = true
  await page.route(/\/api\/albums(\?.*)?$/, (route) => down ? route.fulfill({ status: 500, json: { message: 'x' } }) : route.fulfill({ json: [] }))
  await page.goto('/albums')
  await expect(page.getByRole('button', { name: /다시/ })).toBeVisible()
  await expect(page.getByText(/아직.*없/)).toHaveCount(0)
  down = false
  await page.getByRole('button', { name: /다시/ }).click()
  await expect(page.getByText('아직 사진첩이 없습니다')).toBeVisible()
  await expect(page.getByRole('button', { name: /다시/ })).toHaveCount(0)
})

test('an operator tab with unsaved settings asks before another tab opens', async ({ page }) => {
  await mockAdminApis(page)
  await page.goto('/admin?tab=club-forms')
  await page.getByRole('button', { name: /새 양식|양식 만들기|새로 만들기/ }).first().click()
  await page.getByLabel(/제목|이름/).first().fill('쓰다 만 양식')
  await page.getByRole('tab', { name: '회비' }).click()
  await answer(page, '계속 작성')
  await expect(page).toHaveURL(/tab=club-forms/)
  await expect(page.getByLabel(/제목|이름/).first()).toHaveValue('쓰다 만 양식')
  await page.getByRole('tab', { name: '회비' }).click()
  await answer(page, '떠나기')
  await expect(page).toHaveURL(/tab=dues/)
})

test('every study and works page has one main area, one heading and its own tab title', async ({ page }) => {
  await mockOptionalApis(page)
  const titles = new Set()
  for (const path of ['/apps', '/study', '/study/c', '/study/sql/practice', '/study/certifications', '/study/units/c', '/nowhere-404']) {
    await page.goto(path)
    await expect(page.getByRole('main'), path).toHaveCount(1)
    await expect(page.locator('h1'), path).toHaveCount(1)
    titles.add(await page.title())
  }
  expect(titles.size).toBe(7)
})
