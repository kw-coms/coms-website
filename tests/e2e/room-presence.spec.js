import { expect, test } from '@playwright/test'
import { asMember, mockOptionalApis, signInHint, trackRequests } from './visualSupport.js'

// The 403호 QR check-in is switched off for now (ROOM_CHECK_IN_ENABLED in src/hooks/useRoomPresence.ts). (명세 변경)
// No screen shows the room, links to it or asks the server about it; an old QR on the wall leads home.
// The tests for the switched-on feature are in this file's history; bring them back with the switch.

test.beforeEach(async ({ page }) => {
  await mockOptionalApis(page)
  await page.route('**/api/club-activities/**', (route) => route.fulfill({ status: 200, json: [] }))
  await page.addInitScript(() => window.sessionStorage.setItem('coms.intro.played:v1', '1'))
})

const presence = { count: 3, people: [{ name: '홍길동' }], mePresent: false, meSince: null, hideName: false, canCheckIn: true }

test('a member sees no room card on the home page, and the page never asks about the room', async ({ page }) => {
  await asMember(page)
  const asked = trackRequests(page, /\/api\/room\//)
  await page.route('**/api/room/presence', (route) => route.fulfill({ json: presence }))
  await page.goto('/')
  await expect(page.getByRole('main')).toBeVisible()
  await expect(page.getByRole('region', { name: '지금 403호' })).toHaveCount(0)
  await expect(page.locator('body')).not.toContainText('지금 403호')
  expect(asked).toEqual([])
})

test('the 403호 theme drawing shows no head count on the door', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('kwcoms-appearance-theme:v1', 'room403'); localStorage.setItem('kwcoms-theme-mode:v2', 'light') })
  await asMember(page)
  const asked = trackRequests(page, /\/api\/room\//)
  await page.route('**/api/room/presence', (route) => route.fulfill({ json: presence }))
  await page.goto('/')
  const door = page.getByRole('navigation', { name: '403호 구역' }).getByRole('link', { name: /출입문 · 도구/ })
  await expect(door).toBeVisible()
  await expect(door).not.toContainText('지금 3명')
  expect(asked).toEqual([])
})

test('an old room QR leads home without checking in, and the code never reaches a request or the address', async ({ page }) => {
  await asMember(page)
  const urls = []
  page.on('request', (request) => urls.push(request.url()))
  await page.goto('/room/check-in#code=secret-code_123')
  await expect(page).toHaveURL(/\/$/)
  expect(urls.filter((url) => url.includes('/api/room/'))).toEqual([])
  expect(urls.some((url) => url.includes('secret-code_123'))).toBe(false)
})

test('the room QR page leads an officer home', async ({ page }) => {
  await signInHint(page)
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: { id: 2, name: '임원', studentId: '2022000001', role: 'OFFICER', emailVerified: true } }))
  await page.route('**/api/permissions/me', (route) => route.fulfill({ json: { role: 'OFFICER', permissions: ['activity.write'] } }))
  await page.goto('/room/qr')
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { name: '403호 체크인 QR' })).toHaveCount(0)
})
