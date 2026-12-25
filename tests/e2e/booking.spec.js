import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { asMember, mockOptionalApis, signInHint, trackRequests } from './visualSupport.js'

// 예약·대여: the room timetable and equipment loans for members; managers get their tools in the same page.

// The page works on Seoul dates whatever the browser's zone, so the fixtures do too. Every test runs at one frozen
// moment, Wednesday 10:10 in Seoul of the current week: on the real clock a Sunday-night run (CI, 22:44 KST) found
// every cell of 이번 주 already past, so there was no free cell left to pick.
const NOW = (() => {
  const seoul = new Date(Date.now() + 9 * 3600e3) // Seoul wall clock in the UTC fields (no DST in Korea)
  seoul.setUTCDate(seoul.getUTCDate() - ((seoul.getUTCDay() + 6) % 7) + 2)
  return new Date(Date.UTC(seoul.getUTCFullYear(), seoul.getUTCMonth(), seoul.getUTCDate(), 1, 10)) // 01:10Z = 10:10 KST
})()
const seoulDay = (offset = 0) => {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(NOW)
  const d = new Date(`${today}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + offset)
  return d.toISOString().slice(0, 10)
}
// Monday of this week in Seoul: always inside the week the page opens on.
const thisMonday = () => {
  const d = new Date(`${seoulDay()}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
  return d.toISOString().slice(0, 10)
}

const equipment = [
  { id: 1, name: '노트북', description: '맥북 에어', quantity: 2, available: true, freeNow: 1 },
  { id: 2, name: '아두이노 키트', description: '', quantity: 3, available: false, freeNow: 0 },
]

test.beforeEach(async ({ page }) => {
  // The page offers only slots after now and refuses a pick that has begun by the time it is sent. On the real
  // clock a test started seconds before a :00/:30 edge picked that slot and was refused after it (CI, 09:00:05 KST).
  // Freezing the page clock at NOW keeps the fixtures' Seoul dates and stops the edge from passing mid-test.
  await page.clock.setFixedTime(NOW)
  await mockOptionalApis(page)
  await page.route('**/api/club-activities/**', (route) => route.fulfill({ status: 200, json: [] }))
  await page.addInitScript(() => window.sessionStorage.setItem('coms.intro.played:v1', '1'))
})

const asAssociate = async (page) => {
  await signInHint(page)
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: { id: 6, studentId: '2024000003', name: '준회원', role: 'ASSOCIATE', emailVerified: true } }))
}

const asOfficer = async (page) => {
  await signInHint(page)
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: { id: 2, name: '임원', studentId: '2022000001', role: 'OFFICER', emailVerified: true } }))
  await page.route('**/api/permissions/me', (route) => route.fulfill({ json: { role: 'OFFICER', permissions: [] } }))
}

async function mockRoom(page, state) {
  await page.route('**/api/room-bookings?**', (route) => route.fulfill({ json: { bookings: state.bookings, blocks: state.blocks, canBook: state.canBook ?? true } }))
  await page.route('**/api/room-bookings/pending', (route) => route.fulfill({ json: state.pending ?? [] }))
  await page.route('**/api/room-bookings', async (route) => {
    if (route.request().method() === 'POST') {
      state.posted = route.request().postDataJSON()
      state.bookings.push({ id: 9, startAt: state.posted.startAt, endAt: state.posted.endAt, name: '홍길동', purpose: state.posted.purpose, mine: true, status: 'REQUESTED', rejectReason: null, requestedAt: '2026-01-01T09:00:00' })
      return route.fulfill({ status: 201, json: state.bookings.at(-1) })
    }
    return route.fallback()
  })
}

test('the week timetable shows bookings, blocked times and free cells, and a member books a slot', async ({ page }) => {
  await asMember(page)
  const day = thisMonday()
  const state = {
    bookings: [{ id: 1, startAt: `${day}T10:00:00`, endAt: `${day}T11:00:00`, name: '김부원', purpose: '스터디 준비', mine: false, status: 'APPROVED', rejectReason: null, requestedAt: '2026-01-01T09:00:00' }],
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
  const form = page.getByRole('form', { name: '예약 요청하기' })
  await form.getByLabel('길이').selectOption('90')
  await form.getByLabel(/목적/).fill('팀 회의')
  await form.getByRole('button', { name: '예약 요청' }).click()
  await expect(page.getByText('요청했습니다. 관리자가 승인하면 예약이 확정됩니다.')).toBeVisible()
  // The new request holds its slot as 승인 대기, not as a confirmed booking.
  await expect(grid.getByText('승인 대기').first()).toBeVisible()
  await expect(page.getByRole('region', { name: '내 예약' }).getByText('승인 대기')).toBeVisible()
  expect(state.posted.purpose).toBe('팀 회의')
  expect(state.posted.startAt).toMatch(/:(00|30):00$/)
  expect(state.posted.endAt).toMatch(/:(00|30):00$/)
})

test('a member sees confirmed, rejected (with the reason), expired and cancelled requests as status chips', async ({ page }) => {
  await asMember(page)
  const day = thisMonday()
  const base = { name: '홍길동', purpose: '', mine: true, requestedAt: '2026-01-01T09:00:00' }
  await mockRoom(page, {
    bookings: [
      { ...base, id: 1, startAt: `${day}T10:00:00`, endAt: `${day}T11:00:00`, status: 'APPROVED', rejectReason: null },
      { ...base, id: 2, startAt: `${day}T12:00:00`, endAt: `${day}T13:00:00`, status: 'REJECTED', rejectReason: '행사 준비' },
      { ...base, id: 3, startAt: `${day}T14:00:00`, endAt: `${day}T15:00:00`, status: 'EXPIRED', rejectReason: null },
      { ...base, id: 4, startAt: `${day}T16:00:00`, endAt: `${day}T17:00:00`, status: 'CANCELLED', rejectReason: null },
    ],
    blocks: [],
  })
  await page.goto('/booking')
  const mine = page.getByRole('region', { name: '내 예약' })
  await expect(mine.getByText('확정')).toBeVisible()
  await expect(mine.getByText('거절됨')).toBeVisible()
  await expect(mine).toContainText('사유: 행사 준비')
  await expect(mine.getByText('만료')).toBeVisible()
  await expect(mine.getByText('취소', { exact: true })).toBeVisible()
  // Only the confirmed one can still be cancelled, and only it holds a cell on the grid.
  await expect(mine.getByRole('button', { name: '예약 취소' })).toHaveCount(1)
  await expect(page.getByTestId('room-grid').locator('.bk-booked')).toHaveCount(2)
})

test('an officer approves or rejects (with a reason) a pending room request from the queue', async ({ page }) => {
  await asOfficer(page)
  const day = thisMonday()
  const waiting = (id, name, hour) => ({ id, startAt: `${day}T${hour}:00:00`, endAt: `${day}T${Number(hour) + 1}:00:00`, name, purpose: '스터디', mine: false, status: 'REQUESTED', rejectReason: null, requestedAt: `2026-01-0${id}T09:00:00` })
  const state = { bookings: [], blocks: [], pending: [waiting(1, '김부원', '10'), waiting(2, '이부원', '12')] }
  await mockRoom(page, state)
  const calls = []
  await page.route('**/api/room-bookings/*/approve', (route) => { calls.push(['approve', route.request().url().split('/').at(-2)]); state.pending.shift(); return route.fulfill({ json: {} }) })
  await page.route('**/api/room-bookings/*/reject', (route) => { calls.push(['reject', route.request().url().split('/').at(-2), route.request().postDataJSON().reason]); state.pending.shift(); return route.fulfill({ json: {} }) })
  await page.goto('/booking')
  const queue = page.getByRole('region', { name: '운영진: 승인 대기' })
  await expect(queue.getByRole('listitem')).toHaveCount(2)
  await expect(queue.getByRole('listitem').first()).toContainText('김부원')
  await queue.getByRole('button', { name: /^승인 김부원 \d\d\/\d\d 10:00$/ }).click()
  await expect(queue.getByRole('listitem')).toHaveCount(1)
  await queue.getByRole('button', { name: /^거절 이부원 \d\d\/\d\d 12:00$/ }).click()
  await page.getByRole('dialog').getByRole('textbox').fill('행사 준비')
  await page.getByRole('dialog').getByRole('button', { name: '거절' }).click()
  await expect(queue.getByText('승인을 기다리는 요청이 없습니다.')).toBeVisible()
  expect(calls).toEqual([['approve', '1'], ['reject', '2', '행사 준비']])
})

test('a booking request or decision alert opens the booking page', async ({ page }) => {
  await asMember(page)
  await mockRoom(page, { bookings: [], blocks: [] })
  await page.route('**/api/notifications', (route) => route.fulfill({ json: [
    { id: 41, type: 'STUDY_ACTIVITY', message: '예약이 승인됐습니다: 2030-01-07 10:00~11:00', acceptUrl: '/booking', read: false, createdAt: '2030-01-06T09:00:00' },
  ] }))
  await page.route('**/api/notifications/summary', (route) => route.fulfill({ json: { unreadCount: 1 } }))
  await page.route('**/api/notifications/41/read', (route) => route.fulfill({ json: {} }))
  await page.goto('/')
  await page.getByRole('button', { name: /^알림/ }).first().click()
  await page.getByRole('button', { name: /예약이 승인됐습니다/ }).click()
  await expect(page).toHaveURL(/\/booking$/)
})

test('an associate sees both tabs read-only: no bookable cells, no borrow button, no names', async ({ page }) => {
  await asAssociate(page)
  const day = thisMonday()
  await mockRoom(page, { bookings: [{ id: 1, startAt: `${day}T10:00:00`, endAt: `${day}T11:00:00`, name: null, purpose: '', mine: false, status: 'APPROVED', rejectReason: null, requestedAt: '2026-01-01T09:00:00' }], blocks: [], canBook: false })
  await page.route('**/api/equipment', (route) => route.fulfill({ json: equipment }))
  await page.route('**/api/equipment/loans/mine', (route) => route.fulfill({ json: [] }))
  await page.goto('/booking')
  await expect(page.getByTestId('room-grid')).toBeVisible()
  await expect(page.getByTestId('room-grid').getByRole('button', { name: /예약하기$/ })).toHaveCount(0)
  await expect(page.getByTestId('room-grid').getByLabel(/예약됨 예약/).first()).toBeVisible()
  await expect(page.getByText('정회원만 예약할 수 있습니다.')).toBeVisible()
  await page.getByRole('tab', { name: '장비 대여' }).click()
  await expect(page.getByText('노트북').first()).toBeVisible()
  await expect(page.getByRole('button', { name: '노트북 빌리기' })).toHaveCount(0)
  await expect(page.getByText('정회원만 빌릴 수 있습니다.')).toBeVisible()
  await expect(page.getByRole('region', { name: '운영진: 장비 등록' })).toHaveCount(0)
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
  await page.route('**/api/room-blocks', async (route) => {
    blocked = route.request().postDataJSON()
    state.blocks.push({ id: 3, ...blocked })
    await route.fulfill({ status: 201, json: state.blocks.at(-1) })
  })
  await page.route('**/api/equipment', (route) => route.fulfill({ json: equipment }))
  await page.route('**/api/equipment/loans/mine', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/equipment/loans', (route) => route.fulfill({ json: [
    { id: 7, equipmentId: 1, equipmentName: '노트북', memberName: '홍길동', startDate: '2026-12-10', dueDate: '2026-12-12', note: '발표', status: 'REQUESTED', overdue: false, requestedAt: '2026-12-08T10:00:00', mine: false },
  ] }))
  await page.route('**/api/equipment/loans/7/approve', async (route) => { decided = 'approve'; await route.fulfill({ json: {} }) })
  let saved = null
  await page.route('**/api/equipment/1', async (route) => { saved = route.request().postDataJSON(); await route.fulfill({ json: { ...equipment[0], quantity: 5 } }) })
  await page.goto('/booking')
  const manager = page.getByRole('region', { name: '운영진: 시간 막기' })
  await expect(manager).toBeVisible()
  await manager.getByLabel('사유').fill('정기 모임')
  await manager.getByRole('button', { name: '막기' }).click()
  await expect(page.getByText('시간을 막았습니다.')).toBeVisible()
  expect(blocked.reason).toBe('정기 모임')
  // Moving to next week resets the block form's date to that week: the block lands there and shows on that day.
  await page.getByRole('button', { name: '다음 주' }).click()
  await manager.getByLabel('사유').fill('다음 주 행사')
  await manager.getByRole('button', { name: '막기' }).click()
  await expect.poll(() => blocked.reason).toBe('다음 주 행사')
  const nextMonday = new Date(`${thisMonday()}T00:00:00Z`)
  nextMonday.setUTCDate(nextMonday.getUTCDate() + 7)
  const nextWeek = nextMonday.toISOString().slice(0, 10)
  expect(blocked.startAt.slice(0, 10) >= nextWeek).toBe(true)
  expect(blocked.startAt.slice(0, 10) <= new Date(nextMonday.getTime() + 6 * 86400000).toISOString().slice(0, 10)).toBe(true)
  await expect(page.getByTestId('room-grid').getByText('다음 주 행사')).toBeVisible()
  await page.getByRole('tab', { name: '장비 대여' }).click()
  await expect(page.getByRole('region', { name: '운영진: 장비 등록' })).toBeVisible()
  await page.getByRole('button', { name: '승인 홍길동' }).click()
  await expect.poll(() => decided).toBe('approve')
  // Saving a quantity edit sends that field only, so it cannot undo another officer's change to the rest.
  const editor = page.getByLabel('노트북 관리')
  await editor.getByLabel('수량').fill('5')
  await editor.getByRole('button', { name: '저장' }).click()
  await expect.poll(() => saved).toEqual({ quantity: 5 })
})

test('a group leader picks the 예약 주체 and books the room for the group; /booking?group preselects it', async ({ page }) => {
  await asMember(page)
  const day = thisMonday()
  const state = { bookings: [{ id: 1, startAt: `${day}T10:00:00`, endAt: `${day}T11:00:00`, name: '김부원', purpose: '', mine: false, status: 'APPROVED', rejectReason: null, requestedAt: '2026-01-01T09:00:00', groupId: 7, groupName: '알고리즘 소모임' }], blocks: [] }
  await mockRoom(page, state)
  await page.route('**/api/room-bookings/groups', (route) => route.fulfill({ json: [{ id: 7, name: '알고리즘 소모임', kind: 'CLUB' }, { id: 8, name: 'C 스터디', kind: 'STUDY' }] }))
  await page.goto('/booking?group=8')
  const grid = page.getByTestId('room-grid')
  await grid.getByRole('button', { name: /예약하기$/ }).first().click()
  const form = page.getByRole('form', { name: '예약 요청하기' })
  const subject = form.getByLabel('예약 주체')
  await expect(subject).toHaveValue('8')
  await expect(subject.locator('option')).toHaveText(['나', '알고리즘 소모임 (소모임)', 'C 스터디 (스터디)'])
  await subject.selectOption('7')
  await form.getByRole('button', { name: '예약 요청' }).click()
  await expect(page.getByText('요청했습니다. 관리자가 승인하면 예약이 확정됩니다.')).toBeVisible()
  expect(state.posted.groupId).toBe(7)
})

test('a link to a group the member does not lead never turns into a personal booking by itself', async ({ page }) => {
  await asMember(page)
  const state = { bookings: [], blocks: [] }
  await mockRoom(page, state)
  await page.route('**/api/room-bookings/groups', (route) => route.fulfill({ json: [] }))
  await page.goto('/booking?group=7')
  await page.getByTestId('room-grid').getByRole('button', { name: /예약하기$/ }).first().click()
  const form = page.getByRole('form', { name: '예약 요청하기' })
  await expect(form.getByRole('alert')).toContainText('내가 이끄는 그룹이 아니에요')
  await expect(form.getByRole('button', { name: '예약 요청' })).toBeDisabled()
  await form.getByLabel('예약 주체').selectOption('')
  await form.getByRole('button', { name: '예약 요청' }).click()
  await expect(page.getByText('요청했습니다. 관리자가 승인하면 예약이 확정됩니다.')).toBeVisible()
  expect(state.posted.groupId).toBeUndefined()
})

test('a member who leads no group and has no link gets no 예약 주체 choice', async ({ page }) => {
  await asMember(page)
  await mockRoom(page, { bookings: [], blocks: [] })
  await page.route('**/api/room-bookings/groups', (route) => route.fulfill({ json: [] }))
  await page.goto('/booking')
  await page.getByTestId('room-grid').getByRole('button', { name: /예약하기$/ }).first().click()
  await expect(page.getByRole('form', { name: '예약 요청하기' }).getByLabel('예약 주체')).toHaveCount(0)
})

test('when the led-groups list fails, a group link cannot be submitted until it loads', async ({ page }) => {
  await asMember(page)
  const state = { bookings: [], blocks: [] }
  await mockRoom(page, state)
  let fail = true
  await page.route('**/api/room-bookings/groups', (route) => (fail ? route.fulfill({ status: 500, json: { message: 'x' } }) : route.fulfill({ json: [{ id: 7, name: '알고리즘 소모임', kind: 'CLUB' }] })))
  await page.goto('/booking?group=7')
  await page.getByTestId('room-grid').getByRole('button', { name: /예약하기$/ }).first().click()
  const form = page.getByRole('form', { name: '예약 요청하기' })
  await expect(form.getByText('내가 이끄는 그룹을 불러오지 못해')).toBeVisible()
  await expect(form.getByRole('button', { name: '예약 요청' })).toBeDisabled()
  fail = false
  await form.getByRole('button', { name: /다시/ }).click()
  await expect(form.getByLabel('예약 주체')).toHaveValue('7')
  await form.getByRole('button', { name: '예약 요청' }).click()
  await expect.poll(() => state.posted?.groupId).toBe(7)
})

test('a picked group that disappears from the led-groups list shows a notice and can be swapped for 나', async ({ page }) => {
  await asMember(page)
  const state = { bookings: [], blocks: [] }
  await mockRoom(page, state)
  let groups = [{ id: 7, name: '알고리즘 소모임', kind: 'CLUB' }]
  await page.route('**/api/room-bookings/groups', (route) => route.fulfill({ json: groups }))
  await page.goto('/booking?group=7')
  await page.getByTestId('room-grid').getByRole('button', { name: /예약하기$/ }).first().click()
  const form = page.getByRole('form', { name: '예약 요청하기' })
  await expect(form.getByLabel('예약 주체')).toHaveValue('7')
  groups = []
  // A refetch of the list (here: the tab is left and re-entered) now omits the group.
  await page.getByRole('tab', { name: '장비 대여' }).click()
  await page.getByRole('tab', { name: '403호 예약' }).click()
  await page.getByTestId('room-grid').getByRole('button', { name: /예약하기$/ }).first().click()
  await expect(page.getByRole('form', { name: '예약 요청하기' }).getByRole('alert')).toContainText('지금 내가 이끄는 그룹이 아니에요')
  await expect(page.getByRole('form', { name: '예약 요청하기' }).getByRole('button', { name: '예약 요청' })).toBeDisabled()
  await page.getByRole('form', { name: '예약 요청하기' }).getByLabel('예약 주체').selectOption('')
  await page.getByRole('form', { name: '예약 요청하기' }).getByRole('button', { name: '예약 요청' }).click()
  await expect(page.getByText('요청했습니다. 관리자가 승인하면 예약이 확정됩니다.')).toBeVisible()
  expect(state.posted.groupId).toBeUndefined()
})

test('the group room hides a cached booking list once the server refuses it', async ({ page }) => {
  await asMember(page)
  const day = thisMonday()
  const member = { studentId: '2023000002', name: '홍길동', role: 'MEMBER', status: 'APPROVED', joinedAt: '2026-12-01T10:00:00' }
  const group = { id: 55, name: '보드게임 소모임', topicTags: [], status: 'ACTIVE', kind: 'CLUB', schedule: '', leaderName: '리더', leaderStudentId: 'L', description: '', term: '2026 2학기', manager: false, interestSummary: { total: 0, levels: {}, slots: {} }, version: 1, myMembership: member }
  let refuse = false
  await page.route('**/api/study-groups/55', (route) => route.fulfill({ json: group }))
  await page.route('**/api/study-groups/55/notices', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/study-groups/55/events', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/study-groups/55/polls', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/study-groups/55/room-bookings', (route) => (refuse
    ? route.fulfill({ status: 404, json: { message: 'x' } })
    : route.fulfill({ json: [{ id: 1, startAt: `${day}T10:00:00`, endAt: `${day}T11:00:00`, name: '리더', purpose: '정기 모임', mine: false, status: 'APPROVED', rejectReason: null, requestedAt: null, groupId: 55, groupName: '보드게임 소모임' }] })))
  await page.goto('/groups/55')
  await page.getByRole('tab', { name: '일정' }).click()
  const section = page.getByRole('region', { name: '403호 예약' })
  await expect(section).toContainText('정기 모임')
  await expect(section.getByRole('link', { name: '403호 예약하기' })).toHaveCount(0)
  refuse = true
  await page.getByRole('tab', { name: '공지' }).click()
  await page.getByRole('tab', { name: '일정' }).click()
  await expect(section).toHaveCount(0)
})

test('the group room lists the group bookings with their status in words and gives the leader a booking link', async ({ page }) => {
  await asMember(page)
  const day = thisMonday()
  const member = { studentId: '2023000002', name: '홍길동', role: 'LEADER', status: 'APPROVED', joinedAt: '2026-12-01T10:00:00' }
  const group = { id: 55, name: '보드게임 소모임', topicTags: [], status: 'ACTIVE', kind: 'CLUB', schedule: '', leaderName: '홍길동', leaderStudentId: '2023000002', leader: true, description: '', term: '2026 2학기', manager: true, interestSummary: { total: 0, levels: {}, slots: {} }, version: 1, myMembership: member }
  await page.route('**/api/study-groups/55', (route) => route.fulfill({ json: group }))
  await page.route('**/api/study-groups/55/notices', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/study-groups/55/events', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/study-groups/55/polls', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/study-groups/55/room-bookings', (route) => route.fulfill({ json: [
    { id: 1, startAt: `${day}T10:00:00`, endAt: `${day}T11:00:00`, name: '홍길동', purpose: '정기 모임', mine: true, status: 'APPROVED', rejectReason: null, requestedAt: null, groupId: 55, groupName: '보드게임 소모임' },
    { id: 2, startAt: `${day}T13:00:00`, endAt: `${day}T14:00:00`, name: '홍길동', purpose: '', mine: true, status: 'REQUESTED', rejectReason: null, requestedAt: null, groupId: 55, groupName: '보드게임 소모임' },
  ] }))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/groups/55')
  await page.getByRole('tab', { name: '일정' }).click()
  const section = page.getByRole('region', { name: '403호 예약' })
  await expect(section).toContainText('확정')
  await expect(section).toContainText('승인 대기')
  await expect(section).toContainText('정기 모임')
  await expect(section.getByRole('link', { name: '403호 예약하기' })).toHaveAttribute('href', '/booking?group=55')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('a visitor sees the members gate and the page never asks for booking data', async ({ page }) => {
  const asked = trackRequests(page, /\/api\/(room-bookings|room-blocks|equipment)/)
  await page.goto('/booking')
  await expect(page.locator('[data-members-gate]')).toBeVisible()
  expect(asked).toEqual([])
})

test('the page fits 390px without sideways scroll and without serious accessibility violations', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }) // the page fades in; half-faded text is not its colour
  await page.setViewportSize({ width: 390, height: 844 })
  await asMember(page)
  const day = thisMonday()
  await mockRoom(page, { bookings: [{ id: 1, startAt: `${day}T10:00:00`, endAt: `${day}T12:00:00`, name: '김부원', purpose: '스터디 준비', mine: false, status: 'APPROVED', rejectReason: null, requestedAt: '2026-01-01T09:00:00' }], blocks: [] })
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

// Picking a time: a drag with the mouse, two presses on a phone.
const cellAt = (page, day, time) => page.locator(`[data-slot="${day}T${time}"] button`)
const centre = async (locator) => { const box = await locator.boundingBox(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 } }
const dragTo = async (page, from, to) => {
  await from.scrollIntoViewIfNeeded()
  const a = await centre(from)
  const b = await centre(to)
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move(b.x, b.y, { steps: 6 })
  await page.mouse.up()
}
const booked = (day, start, end) => ({ id: 1, startAt: `${day}T${start}:00`, endAt: `${day}T${end}:00`, name: '김부원', purpose: '', mine: false, status: 'APPROVED', rejectReason: null, requestedAt: '2026-01-01T09:00:00' })
const label = (day) => `${day.slice(5, 7)}/${day.slice(8, 10)}`

test('a drag picks a time in one go: down or up, on one day, never over a booking or 3 hours', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await asMember(page)
  const day = seoulDay(1)
  const state = { bookings: [booked(day, '13:00', '14:00')], blocks: [] }
  await mockRoom(page, state)
  await page.goto('/booking')
  const form = page.getByRole('form', { name: '예약 요청하기' })
  const grid = page.getByTestId('room-grid')
  // Upwards, and into the next day's column: it stays on the day it began and stops below the 13:00 booking.
  await dragTo(page, cellAt(page, day, '15:00'), page.locator(`[data-slot="${seoulDay(2)}T12:00"]`))
  await expect(form).toContainText(`${label(day)} 14:00부터 15:30까지`)
  await expect(grid.locator('.bk-picked')).toHaveCount(3)
  // Far down: 3 hours at most.
  await dragTo(page, cellAt(page, day, '14:30'), page.locator(`[data-slot="${day}T19:00"]`))
  await expect(form).toContainText('14:30부터 17:30까지')
  // The last picked cell is a handle for the end.
  await dragTo(page, cellAt(page, day, '17:00'), cellAt(page, day, '15:30'))
  await expect(form).toContainText('14:30부터 16:00까지')
  await expect(form.getByLabel('길이')).toHaveValue('90')
  // Back to the cell it began on and released there: one slot, and the click after it does not start a new pick.
  const start = await centre(cellAt(page, day, '10:00'))
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(start.x, start.y + 60, { steps: 3 })
  // The form is out of the way while the drag goes on.
  await expect(form).toBeHidden()
  await page.mouse.move(start.x, start.y, { steps: 3 })
  await page.mouse.up()
  await expect(form).toContainText('10:00부터 10:30까지')
  // The request button looks like a button (its class did not exist once).
  expect(await form.getByRole('button', { name: '예약 요청' }).evaluate((node) => getComputedStyle(node).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)')
  await form.getByRole('button', { name: '예약 요청' }).click()
  await expect.poll(() => state.posted).toMatchObject({ startAt: `${day}T10:00:00`, endAt: `${day}T10:30:00` })
})

test('two clicks pick a start and an end, and no offered length runs into the next booking', async ({ page }) => {
  await asMember(page)
  const day = seoulDay(1)
  await mockRoom(page, { bookings: [booked(day, '13:00', '14:00')], blocks: [] })
  await page.goto('/booking')
  const form = page.getByRole('form', { name: '예약 요청하기' })
  await cellAt(page, day, '15:00').click()
  await expect(form).toContainText('15:00부터 16:00까지')
  await cellAt(page, day, '17:00').click()
  await expect(form).toContainText('15:00부터 17:30까지')
  // The pick is complete, so the next click starts over; an earlier cell, or one behind a booking, is a new start too.
  await cellAt(page, day, '16:00').click()
  await expect(form).toContainText('16:00부터 17:00까지')
  await cellAt(page, day, '12:30').click()
  await expect(form).toContainText('12:30부터 13:00까지')
  await expect(form.getByLabel('길이').locator('option')).toHaveText(['30분'])
  await cellAt(page, day, '14:00').click()
  await expect(form).toContainText('14:00부터 15:00까지')
  // The keyboard lands in the form, which comes after the whole timetable.
  await cellAt(page, day, '18:00').focus()
  await page.keyboard.press('Enter')
  await expect(form).toContainText('18:00부터 19:00까지')
  await expect(form.getByLabel('길이')).toBeFocused()
})

test('a pick ends when someone else takes its start, and a lost release does not leave a drag running', async ({ page }) => {
  await asMember(page)
  const day = seoulDay(1)
  const state = { bookings: [{ ...booked(day, '09:00', '09:30'), id: 5, mine: true }], blocks: [] }
  await mockRoom(page, state)
  await page.route('**/api/room-bookings/5', (route) => {
    state.bookings = [booked(day, '15:00', '15:30')]
    return route.fulfill({ status: 204 })
  })
  await page.goto('/booking')
  const form = page.getByRole('form', { name: '예약 요청하기' })
  // A system menu can take the release: the pointer then moves with no button held.
  await cellAt(page, day, '15:00').scrollIntoViewIfNeeded()
  const start = await centre(cellAt(page, day, '15:00'))
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.evaluate(({ x, y }) => window.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, buttons: 0 })), { x: start.x, y: start.y + 90 })
  await expect(page.getByTestId('room-grid')).not.toHaveClass(/is-dragging/)
  await expect(form).toHaveCount(0)
  await page.mouse.up()
  await expect(form).toContainText('15:00부터 16:00까지')
  // The list is read again after the member's own booking is cancelled, and 15:00 now belongs to someone else.
  await page.getByTestId('room-grid').getByRole('button', { name: /예약 취소/ }).first().click()
  await page.getByRole('alertdialog').or(page.getByRole('dialog')).getByRole('button', { name: /확인|취소하기|예약 취소/ }).first().click()
  await expect(page.getByText('고른 시간은 이제 예약할 수 없어요.')).toBeVisible()
  await expect(form).toHaveCount(0)
})

test('an officer can block the picked time from the same form', async ({ page }) => {
  await asOfficer(page)
  const day = seoulDay(1)
  const state = { bookings: [], blocks: [] }
  await mockRoom(page, state)
  let blocked = null
  await page.route('**/api/room-blocks', async (route) => {
    blocked = route.request().postDataJSON()
    state.blocks.push({ id: 3, ...blocked })
    await route.fulfill({ status: 201, json: state.blocks.at(-1) })
  })
  await page.goto('/booking')
  await dragTo(page, cellAt(page, day, '14:00'), cellAt(page, day, '15:30'))
  const form = page.getByRole('form', { name: '예약 요청하기' })
  await form.getByLabel(/목적/).fill('정기 모임')
  await form.getByRole('button', { name: '이 시간 막기' }).click()
  await expect(page.getByTestId('room-grid').getByText('정기 모임')).toBeVisible()
  expect(blocked).toEqual({ startAt: `${day}T14:00:00`, endAt: `${day}T16:00:00`, reason: '정기 모임' })
  await expect(form).toHaveCount(0)
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('two taps pick the time, the last cell drags, and a finger anywhere else scrolls the page', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await asMember(page)
    const day = seoulDay(1)
    await mockRoom(page, { bookings: [], blocks: [] })
    await page.goto('/booking')
    await page.getByRole('group', { name: '요일 고르기' }).getByRole('button').nth(3).tap()
    const touch = await page.context().newCDPSession(page)
    const swipe = async (from, dy) => {
      const { x, y } = await centre(from)
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      for (let i = 1; i <= 8; i++) await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + (dy * i) / 8 }] })
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    }
    const form = page.getByRole('form', { name: '예약 요청하기' })
    await swipe(cellAt(page, day, '12:00'), -200)
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100)
    await expect(form).toHaveCount(0)

    await cellAt(page, day, '13:00').tap()
    await expect(form).toContainText('13:00부터 14:00까지')
    await cellAt(page, day, '15:00').tap()
    await expect(form).toContainText('13:00부터 15:30까지')
    // The form is on the screen, holds its fields, and does not cover the picked time.
    const box = await form.boundingBox()
    expect(box.y).toBeGreaterThan(58)
    expect(box.y + box.height).toBeLessThanOrEqual(844)
    for (const field of [form.getByLabel('길이'), form.getByLabel(/목적/)]) {
      const inner = await field.boundingBox()
      expect(inner.x + inner.width).toBeLessThanOrEqual(box.x + box.width)
    }
    const last = await cellAt(page, day, '15:00').boundingBox()
    expect(last.y + last.height).toBeLessThanOrEqual(box.y)

    const before = await page.evaluate(() => window.scrollY)
    await swipe(cellAt(page, day, '15:00'), -last.height * 2)
    await expect(form).toContainText('13:00부터 14:30까지')
    expect(await page.evaluate(() => window.scrollY)).toBe(before)
  })

  test('the purpose field keeps a usable width when a leader also picks who books', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await asMember(page)
    const day = seoulDay(1)
    await mockRoom(page, { bookings: [], blocks: [] })
    await page.route('**/api/room-bookings/groups', (route) => route.fulfill({ json: [{ id: 7, name: '알고리즘 소모임', kind: 'CLUB' }] }))
    await page.goto('/booking')
    await page.getByRole('group', { name: '요일 고르기' }).getByRole('button').nth(3).tap()
    await cellAt(page, day, '15:00').tap()
    const form = page.getByRole('form', { name: '예약 요청하기' })
    await expect(form.getByLabel('예약 주체')).toBeVisible()
    expect((await form.getByLabel(/목적/).boundingBox()).width).toBeGreaterThan(120)
    const last = await cellAt(page, day, '15:30').boundingBox()
    expect(last.y + last.height).toBeLessThanOrEqual((await form.boundingBox()).y)
  })
})
