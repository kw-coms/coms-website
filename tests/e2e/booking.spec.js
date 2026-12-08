import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { asMember, mockOptionalApis, signInHint, trackRequests } from './visualSupport.js'

// 예약·대여: the room timetable and equipment loans for members; managers get their tools in the same page.

const pad = (n) => String(n).padStart(2, '0')
const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
// Monday of this week: always inside the week the page opens on.
const thisMonday = () => { const d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d }

const equipment = [
  { id: 1, name: '노트북', description: '맥북 에어', quantity: 2, available: true, freeNow: 1 },
  { id: 2, name: '아두이노 키트', description: '', quantity: 3, available: false, freeNow: 0 },
]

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

async function mockRoom(page, state) {
  await page.route('**/api/room-bookings?**', (route) => route.fulfill({ json: { bookings: state.bookings, blocks: state.blocks, canBook: state.canBook ?? true } }))
  await page.route('**/api/room-bookings', async (route) => {
    if (route.request().method() === 'POST') {
      state.posted = route.request().postDataJSON()
      state.bookings.push({ id: 9, startAt: state.posted.startAt, endAt: state.posted.endAt, name: '홍길동', purpose: state.posted.purpose, mine: true })
      return route.fulfill({ status: 201, json: state.bookings.at(-1) })
    }
    return route.fallback()
  })
}

test('the week timetable shows bookings, blocked times and free cells, and a member books a slot', async ({ page }) => {
  await asMember(page)
  const day = keyOf(thisMonday())
  const state = {
    bookings: [{ id: 1, startAt: `${day}T10:00:00`, endAt: `${day}T11:00:00`, name: '김부원', purpose: '스터디 준비', mine: false }],
    blocks: [{ id: 1, startAt: `${day}T18:00:00`, endAt: `${day}T20:00:00`, reason: '정기 모임' }],
  }
  await mockRoom(page, state)
  await page.goto('/booking')
  await expect(page.getByRole('heading', { name: '예약·대여', level: 1 })).toBeVisible()
  const grid = page.getByTestId('room-grid')
  await expect(grid).toBeVisible()
  await expect(grid.getByText('김부원').first()).toBeVisible()
  await expect(grid.getByText('스터디 준비')).toBeVisible()
  await expect(grid.getByText('정기 모임')).toBeVisible()
  // Others' bookings are not buttons for a plain member; free cells are.
  await expect(grid.getByRole('button', { name: /김부원 예약 취소/ })).toHaveCount(0)
  await page.getByRole('button', { name: '다음 주' }).click()
  await page.getByRole('button', { name: '이번 주' }).click()
  const free = grid.getByRole('button', { name: /예약하기$/ }).first()
  await free.click()
  const form = page.getByRole('form', { name: '예약 만들기' })
  await form.getByLabel('길이').selectOption('90')
  await form.getByLabel(/목적/).fill('팀 회의')
  await form.getByRole('button', { name: '예약하기' }).click()
  await expect(page.getByText('예약했습니다.')).toBeVisible()
  expect(state.posted.purpose).toBe('팀 회의')
  expect(state.posted.startAt).toMatch(/:(00|30):00$/)
  expect(state.posted.endAt).toMatch(/:(00|30):00$/)
})

test('an associate sees the timetable but no bookable cells', async ({ page }) => {
  await asMember(page)
  await mockRoom(page, { bookings: [], blocks: [], canBook: false })
  await page.goto('/booking')
  await expect(page.getByTestId('room-grid')).toBeVisible()
  await expect(page.getByTestId('room-grid').getByRole('button', { name: /예약하기$/ })).toHaveCount(0)
  await expect(page.getByText('정회원만 예약할 수 있습니다.')).toBeVisible()
})

test('a member asks to borrow equipment and sees their loans, with late ones marked', async ({ page }) => {
  await asMember(page)
  await mockRoom(page, { bookings: [], blocks: [] })
  let posted = null
  await page.route('**/api/equipment', (route) => route.fulfill({ json: equipment }))
  await page.route('**/api/equipment/loans/mine', (route) => route.fulfill({ json: [
    { id: 5, equipmentId: 1, equipmentName: '노트북', memberName: null, startDate: '2026-11-01', dueDate: '2026-11-05', note: '', status: 'APPROVED', overdue: true, requestedAt: '2026-10-30T10:00:00', mine: true },
  ] }))
  await page.route('**/api/equipment/loans', async (route) => {
    posted = route.request().postDataJSON()
    await route.fulfill({ status: 201, json: { id: 6 } })
  })
  await page.goto('/booking')
  await page.getByRole('tab', { name: '장비 대여' }).click()
  await expect(page.getByText('오늘 1/2개')).toBeVisible()
  await expect(page.getByText('대여 중지')).toBeVisible()
  await expect(page.getByRole('button', { name: '아두이노 키트 빌리기' })).toHaveCount(0)
  await expect(page.getByRole('region', { name: '내 대여' })).toContainText('반납 지연')
  await page.getByRole('button', { name: '노트북 빌리기' }).click()
  await page.getByRole('form', { name: '노트북 빌리기' }).getByLabel(/쓰임새/).fill('해커톤')
  await page.getByRole('button', { name: '신청하기' }).click()
  await expect(page.getByText(/신청했습니다/)).toBeVisible()
  expect(posted).toMatchObject({ equipmentId: 1, note: '해커톤' })
  // No manager tools for a plain member.
  await expect(page.getByRole('region', { name: '운영진: 장비 등록' })).toHaveCount(0)
})

test('an officer manages equipment, decides loans and blocks room time', async ({ page }) => {
  await asOfficer(page)
  const state = { bookings: [], blocks: [] }
  await mockRoom(page, state)
  let decided = null
  let blocked = null
  await page.route('**/api/room-blocks', async (route) => { blocked = route.request().postDataJSON(); await route.fulfill({ status: 201, json: { id: 3, ...blocked } }) })
  await page.route('**/api/equipment', (route) => route.fulfill({ json: equipment }))
  await page.route('**/api/equipment/loans/mine', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/equipment/loans', (route) => route.fulfill({ json: [
    { id: 7, equipmentId: 1, equipmentName: '노트북', memberName: '홍길동', startDate: '2026-12-10', dueDate: '2026-12-12', note: '발표', status: 'REQUESTED', overdue: false, requestedAt: '2026-12-08T10:00:00', mine: false },
  ] }))
  await page.route('**/api/equipment/loans/7/approve', async (route) => { decided = 'approve'; await route.fulfill({ json: {} }) })
  await page.goto('/booking')
  const manager = page.getByRole('region', { name: '운영진: 시간 막기' })
  await expect(manager).toBeVisible()
  await manager.getByLabel('사유').fill('정기 모임')
  await manager.getByRole('button', { name: '막기' }).click()
  await expect(page.getByText('시간을 막았습니다.')).toBeVisible()
  expect(blocked.reason).toBe('정기 모임')
  await page.getByRole('tab', { name: '장비 대여' }).click()
  await expect(page.getByRole('region', { name: '운영진: 장비 등록' })).toBeVisible()
  await page.getByRole('button', { name: '승인 홍길동' }).click()
  await expect.poll(() => decided).toBe('approve')
})

test('a visitor sees the members gate and the page never asks for booking data', async ({ page }) => {
  const asked = trackRequests(page, /\/api\/(room-bookings|room-blocks|equipment)/)
  await page.goto('/booking')
  await expect(page.locator('[data-members-gate]')).toBeVisible()
  expect(asked).toEqual([])
})

test('the page fits 390px without sideways scroll and without serious accessibility violations', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await asMember(page)
  const day = keyOf(thisMonday())
  await mockRoom(page, { bookings: [{ id: 1, startAt: `${day}T10:00:00`, endAt: `${day}T12:00:00`, name: '김부원', purpose: '스터디 준비', mine: false }], blocks: [] })
  await page.route('**/api/equipment', (route) => route.fulfill({ json: equipment }))
  await page.route('**/api/equipment/loans/mine', (route) => route.fulfill({ json: [] }))
  await page.goto('/booking')
  await expect(page.getByTestId('room-grid')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  const scan = async () => {
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
    expect(results.violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([])
  }
  await scan()
  await page.getByRole('tab', { name: '장비 대여' }).click()
  await expect(page.getByText('노트북').first()).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await scan()
})
