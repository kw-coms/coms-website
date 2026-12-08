import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { asMember, mockOptionalApis, signInHint, trackRequests } from './visualSupport.js'

// "지금 403호": members see who is in the club room; visitors see nothing and never ask.

const presence = (over = {}) => ({
  count: 2, people: [{ name: '홍길동' }, { name: '회원' }], mePresent: false, meSince: null, hideName: false, canCheckIn: true, ...over,
})

test.beforeEach(async ({ page }) => {
  await mockOptionalApis(page)
  await page.route('**/api/club-activities/**', (route) => route.fulfill({ status: 200, json: [] }))
  await page.addInitScript(() => window.sessionStorage.setItem('coms.intro.played:v1', '1'))
})

const asOfficer = async (page) => {
  await signInHint(page)
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: { id: 2, name: '임원', studentId: '2022000001', role: 'OFFICER', emailVerified: true } }))
  await page.route('**/api/permissions/me', (route) => route.fulfill({ json: { role: 'OFFICER', permissions: ['activity.write'] } }))
}

test('a member sees who is in 403호 on the home page and can hide their name', async ({ page }) => {
  await asMember(page)
  let state = presence()
  await page.route('**/api/room/presence', (route) => route.fulfill({ json: state }))
  await page.route('**/api/room/preference', async (route) => {
    state = presence({ hideName: route.request().postDataJSON().hideName })
    await route.fulfill({ json: state })
  })
  await page.goto('/')
  const card = page.getByRole('region', { name: '지금 403호' })
  await expect(card.getByTestId('room-now-count')).toHaveText('2명')
  await expect(card.getByRole('list', { name: '403호에 있는 사람' }).getByRole('listitem')).toHaveText(['홍길동', '회원'])
  await card.getByRole('checkbox', { name: '체크인할 때 이름 숨기기' }).click()
  await expect(card.getByRole('checkbox', { name: '체크인할 때 이름 숨기기' })).toBeChecked()
})

test('a visitor sees nothing about the room and the page never asks for it', async ({ page }) => {
  const asked = trackRequests(page, /\/api\/room\//)
  await page.goto('/')
  await expect(page.getByRole('region', { name: '지금 403호' })).toHaveCount(0)
  await expect(page.locator('body')).not.toContainText('지금 403호')
  expect(asked).toEqual([])
})

test('the 403호 theme drawing shows 지금 N명 on the door for a member, and nothing when empty', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('kwcoms-appearance-theme:v1', 'room403'); localStorage.setItem('kwcoms-theme-mode:v2', 'light') })
  await asMember(page)
  let state = presence({ count: 3 })
  await page.route('**/api/room/presence', (route) => route.fulfill({ json: state }))
  await page.goto('/')
  const labels = page.getByRole('navigation', { name: '403호 구역' })
  await expect(labels.getByRole('link', { name: /출입문 · 도구/ })).toContainText('지금 3명')
  state = presence({ count: 0, people: [] })
  await page.reload()
  await expect(labels.getByRole('link', { name: /출입문 · 도구/ })).toBeVisible()
  await expect(labels.getByRole('link', { name: /출입문 · 도구/ })).not.toContainText('지금 0명')
})

// Every URL the page asks for, so a test can prove the room code never appears in one.
const requestUrls = (page) => {
  const urls = []
  page.on('request', (request) => urls.push(request.url()))
  return urls
}

test('scanning the QR checks the member in and takes the code out of the address', async ({ page }) => {
  const urls = requestUrls(page)
  await asMember(page)
  let state = presence({ count: 1, people: [{ name: '홍길동' }] })
  let posted = null
  await page.route('**/api/room/presence', (route) => route.fulfill({ json: state }))
  await page.route('**/api/room/check-in', async (route) => {
    posted = route.request().postDataJSON()
    state = presence({ count: 2, people: [{ name: '홍길동' }, { name: '홍길동' }], mePresent: true, meSince: '2026-12-08T10:00:00' })
    await route.fulfill({ json: state })
  })
  await page.route('**/api/room/check-out', async (route) => {
    state = presence({ count: 1, people: [{ name: '홍길동' }] })
    await route.fulfill({ json: state })
  })
  await page.goto('/room/check-in#code=secret-code_123')
  await expect(page.getByRole('status').filter({ hasText: '403호에 있는 것으로 표시했습니다' })).toContainText('지금 2명')
  expect(posted).toEqual({ code: 'secret-code_123' })
  await expect(page).toHaveURL(/\/room\/check-in$/)
  expect(urls.filter((url) => url.includes('secret-code_123'))).toEqual([])
  expect(await page.evaluate(() => window.sessionStorage.getItem('coms:room-code'))).toBeNull()
  await page.getByRole('button', { name: '나가기' }).click()
  await expect(page.getByRole('button', { name: '나가기' })).toHaveCount(0)
})

test('a visitor scanning the QR keeps the code out of the address and out of every request, and checks in after signing in', async ({ page }) => {
  const urls = requestUrls(page)
  await page.goto('/room/check-in#code=visitor-code_456')
  await expect(page).toHaveURL(/\/room\/check-in$/)
  expect(await page.evaluate(() => window.location.href)).not.toContain('visitor-code_456')
  expect(await page.evaluate(() => window.sessionStorage.getItem('coms:room-code'))).toBe('visitor-code_456')
  // Signed in later in the same tab: the check-in carries on without the code in the address.
  await asMember(page)
  let posted = null
  await page.route('**/api/room/presence', (route) => route.fulfill({ json: presence() }))
  await page.route('**/api/room/check-in', async (route) => {
    posted = route.request().postDataJSON()
    await route.fulfill({ json: presence({ mePresent: true, meSince: '2026-12-08T10:00:00' }) })
  })
  await page.goto('/room/check-in')
  await expect(page.getByRole('status').filter({ hasText: '403호에 있는 것으로 표시했습니다' })).toBeVisible()
  expect(posted).toEqual({ code: 'visitor-code_456' })
  expect(urls.filter((url) => url.includes('visitor-code_456'))).toEqual([])
})

test('when the presence request fails the code still never reaches a URL', async ({ page }) => {
  const urls = requestUrls(page)
  await asMember(page)
  await page.route('**/api/room/presence', (route) => route.fulfill({ status: 500, json: { message: 'down' } }))
  await page.goto('/room/check-in#code=failing-code_789')
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page).toHaveURL(/\/room\/check-in$/)
  expect(urls.filter((url) => url.includes('failing-code_789'))).toEqual([])
})

test('leaving and hiding the name show an error and a retry when the save fails', async ({ page }) => {
  await asMember(page)
  const state = presence({ mePresent: true, meSince: '2026-12-08T10:00:00' })
  await page.route('**/api/room/presence', (route) => route.fulfill({ json: state }))
  let leaveFails = true
  await page.route('**/api/room/check-out', (route) => leaveFails
    ? route.fulfill({ status: 500, json: { message: 'down' } })
    : route.fulfill({ json: presence() }))
  await page.goto('/room/check-in')
  await page.getByRole('button', { name: '나가기' }).click()
  await expect(page.getByRole('alert').filter({ hasText: '저장하지 못했습니다' })).toBeVisible()
  leaveFails = false
  await page.getByRole('button', { name: '다시 시도' }).click()
  await expect(page.getByRole('button', { name: '나가기' })).toHaveCount(0)
})

test('scanning again in a tab already on the page checks in again and clears the address', async ({ page }) => {
  const urls = requestUrls(page)
  await asMember(page)
  const posted = []
  await page.route('**/api/room/presence', (route) => route.fulfill({ json: presence() }))
  await page.route('**/api/room/check-in', async (route) => {
    posted.push(route.request().postDataJSON().code)
    await route.fulfill({ json: presence({ mePresent: true, meSince: '2026-12-08T10:00:00' }) })
  })
  await page.goto('/room/check-in#code=first-code_1')
  await expect.poll(() => posted.length).toBe(1)
  await page.evaluate(() => { window.location.hash = '#code=second-code_2' })
  await expect.poll(() => posted).toEqual(['first-code_1', 'second-code_2'])
  await expect(page).toHaveURL(/\/room\/check-in$/)
  expect(await page.evaluate(() => window.location.href)).not.toContain('second-code_2')
  expect(urls.filter((url) => url.includes('second-code_2'))).toEqual([])
})

test('retrying the hide-name save sends the same choice even if the first request went through', async ({ page }) => {
  await asMember(page)
  const sent = []
  let state = presence({ mePresent: true, meSince: '2026-12-08T10:00:00' })
  await page.route('**/api/room/presence', (route) => route.fulfill({ json: state }))
  await page.route('**/api/room/preference', async (route) => {
    const { hideName } = route.request().postDataJSON()
    sent.push(hideName)
    state = { ...state, hideName }
    // The first answer is lost although the server already saved it.
    if (sent.length === 1) return route.fulfill({ status: 500, json: { message: 'lost' } })
    return route.fulfill({ json: state })
  })
  await page.goto('/room/check-in')
  await page.getByRole('checkbox', { name: '체크인할 때 이름 숨기기' }).click()
  await page.getByRole('button', { name: '다시 시도' }).click()
  await expect.poll(() => sent).toEqual([true, true])
  await expect(page.getByRole('checkbox', { name: '체크인할 때 이름 숨기기' })).toBeChecked()
})

test('after losing access the page no longer shows the cached head count', async ({ page }) => {
  await page.clock.install()
  await asMember(page)
  let denied = false
  await page.route('**/api/room/presence', (route) => denied
    ? route.fulfill({ status: 404, json: { message: 'Not found' } })
    : route.fulfill({ json: presence({ count: 7 }) }))
  await page.goto('/room/check-in')
  await expect(page.getByText('지금 7명')).toHaveCount(0)
  await page.getByRole('checkbox', { name: '체크인할 때 이름 숨기기' }).waitFor()
  denied = true
  // The page polls every minute; the next poll is the one that finds the access gone.
  await page.clock.fastForward(61_000)
  await expect(page.getByRole('checkbox', { name: '체크인할 때 이름 숨기기' })).toHaveCount(0)
  await expect(page.getByRole('alert')).toBeVisible()
})

test('an associate member sees no room card, because the room is for full members only', async ({ page }) => {
  await asMember(page)
  await page.route('**/api/room/presence', (route) => route.fulfill({ status: 404, json: { message: 'Not found' } }))
  await page.goto('/')
  await expect(page.getByRole('region', { name: '지금 403호' })).toHaveCount(0)
})

test('a wrong or old code shows the server message', async ({ page }) => {
  await asMember(page)
  await page.route('**/api/room/presence', (route) => route.fulfill({ json: presence() }))
  await page.route('**/api/room/check-in', (route) => route.fulfill({ status: 404, json: { message: '방 코드가 맞지 않습니다. 동아리방의 최신 QR을 다시 찍어 주세요.' } }))
  await page.goto('/room/check-in#code=old')
  await expect(page.getByRole('alert')).toContainText('방 코드가 맞지 않습니다')
})

test('an officer makes the room QR, asks before replacing it, and the page fits 390px without serious a11y violations', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await asOfficer(page)
  let configured = false
  await page.route('**/api/room/code', (route) => route.fulfill({ json: { configured, rotatedAt: configured ? '2026-12-08T09:00:00' : null } }))
  let made = 0
  await page.route('**/api/room/code/rotate', (route) => {
    configured = true
    made += 1
    return route.fulfill({ json: { code: `${made}A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8S9t0U1v`.slice(0, 43), rotatedAt: '2026-12-08T09:00:00' } })
  })
  await page.goto('/room/qr')
  await expect(page.getByRole('heading', { name: '403호 체크인 QR' })).toBeVisible()
  await page.getByRole('button', { name: '코드 만들기' }).click()
  await expect(page.getByRole('img', { name: '403호 체크인 QR 코드' })).toBeVisible()
  await expect(page.getByRole('button', { name: '인쇄' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(results.violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => v.id)).toEqual([])
  // Replacing the code asks first; cancelling keeps the QR and makes no new code.
  await page.getByRole('button', { name: '새 코드 만들기' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /취소|아니오/ }).click()
  expect(made).toBe(1)
  const first = await page.getByRole('img', { name: '403호 체크인 QR 코드' }).locator('path').getAttribute('d')
  await page.getByRole('button', { name: '새 코드 만들기' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '새 코드 만들기' }).click()
  await expect.poll(() => made).toBe(2)
  // A new code is a different QR.
  await expect.poll(() => page.getByRole('img', { name: '403호 체크인 QR 코드' }).locator('path').first().getAttribute('d')).not.toBe(first)
})

test('a plain member is told the QR page needs a permission', async ({ page }) => {
  await asMember(page)
  await page.route('**/api/permissions/me', (route) => route.fulfill({ json: { role: 'USER', permissions: [] } }))
  await page.goto('/room/qr')
  await expect(page.getByRole('alert')).toContainText('권한이 필요합니다')
})

test('the home card fits a 390px phone without sideways scroll', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await asMember(page)
  await page.route('**/api/room/presence', (route) => route.fulfill({ json: presence() }))
  await page.goto('/')
  await expect(page.getByTestId('room-now-count')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})
