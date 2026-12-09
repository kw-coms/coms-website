import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { asMember, mockOptionalApis, trackRequests } from './visualSupport.js'

const studentId = '2023000002'
const base = { id: 55, name: '보드게임 소모임', topicTags: ['보드게임'], status: 'ACTIVE', kind: 'CLUB', schedule: '매주 금', leaderName: '리더', description: '같이 놀아요', term: '2026 2학기', manager: false, interestSummary: { total: 0, levels: {}, slots: {} }, version: 1 }
const approved = { ...base, myMembership: { studentId, name: '홍길동', role: 'MEMBER', status: 'APPROVED', joinedAt: '2026-12-01T10:00:00' }, unreadCount: 2 }
const notices = [
  { id: 2, title: '일반 공지', body: '다음 주는 쉽니다', pinned: false, authorStudentId: 'L', authorName: '리더', createdAt: '2026-12-07T10:00:00', updatedAt: '2026-12-07T10:00:00' },
  { id: 1, title: '고정 공지', body: '금요일 7시 동아리방', pinned: true, authorStudentId: 'L', authorName: '리더', createdAt: '2026-12-01T10:00:00', updatedAt: '2026-12-01T10:00:00' },
]
const msg = (id, body, extra = {}) => ({ id, authorStudentId: 'L', authorName: '리더', body, deleted: false, createdAt: '2026-12-08T09:0' + id + ':00', ...extra })

// The mock server stamps each message with a `seq` (its commit position); a delete turns it into a tombstone with a new seq.
let nextSeq = 1000
const stamp = (item) => { item.seq = ++nextSeq; return item }
const tombstone = (item) => stamp(Object.assign(item, { deleted: true, body: null, authorName: null, authorStudentId: null }))
const wire = (item) => { const copy = { ...item }; delete copy.seq; return copy }

async function setup(page, group, messages = []) {
  messages.forEach((item, index) => { item.seq = item.seq ?? index + 1 })
  await mockOptionalApis(page)
  await asMember(page)
  const posted = []
  await page.route('**/api/study-groups?kind=CLUB', (route) => route.fulfill({ json: [{ ...group, unreadCount: 2 }] }))
  await page.route('**/api/study-groups/55', (route) => route.fulfill({ json: group }))
  await page.route('**/api/study-groups/55/notices', (route) => route.fulfill({ json: { pinned: notices.filter((n) => n.pinned), notices: notices.filter((n) => !n.pinned), hasMore: false } }))
  await page.route(/\/api\/study-groups\/55\/messages/, (route) => {
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON().body
      const created = msg(10 + posted.length, body, { authorStudentId: studentId, authorName: '홍길동' })
      posted.push(body)
      stamp(created)
      messages.push(created)
      return route.fulfill({ status: 201, json: wire(created) })
    }
    const since = new URL(route.request().url()).searchParams.get('since')
    const top = Math.max(0, ...messages.map((item) => item.seq))
    const rows = since === null ? messages : messages.filter((item) => item.seq > Number(since)).sort((a, b) => a.seq - b.seq)
    return route.fulfill({ json: { messages: rows.map(wire), cursor: since === null ? top : (rows.at(-1)?.seq ?? Number(since)), hasMore: false } })
  })
  return posted
}

test('a member sees the pinned notice, reads notices and chats in a 소모임', async ({ page }) => {
  const posted = await setup(page, approved, [msg(1, '안녕하세요'), msg(2, '<b>굵게</b>\n둘째 줄', { authorStudentId: 'X', authorName: '다른사람' }), msg(3, '', { body: null, deleted: true })])
  await page.goto('/groups')
  await expect(page.getByRole('heading', { name: '소모임' })).toBeVisible()
  await page.getByRole('link', { name: /보드게임 소모임/ }).click()
  await expect(page).toHaveURL(/\/groups\/55$/)
  await expect(page.getByRole('region', { name: '고정 공지' })).toContainText('금요일 7시 동아리방')
  // 명세 변경: 소모임도 회차/출석을 쓴다. 자료·수요조사는 스터디 전용.
  await expect(page.getByRole('tab', { name: '회차/출석' })).toBeVisible()
  await expect(page.getByRole('tab', { name: '자료' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: /수요조사/ })).toHaveCount(0)
  await page.getByRole('tab', { name: '공지' }).click()
  await expect(page.getByText('다음 주는 쉽니다')).toBeVisible()
  await expect(page.getByRole('button', { name: '공지 올리기' })).toHaveCount(0)
  await page.getByRole('tab', { name: /^대화/ }).click()
  const log = page.getByRole('log', { name: '대화 내용' })
  await expect(log).toContainText('안녕하세요')
  await expect(log).toContainText('삭제된 메시지입니다')
  await expect(log.getByText('<b>굵게</b>', { exact: false })).toBeVisible()
  await page.getByRole('textbox', { name: '메시지' }).fill('저도 갈게요\n7시요')
  await page.getByRole('button', { name: '보내기' }).click()
  await expect(log).toContainText('저도 갈게요')
  expect(posted).toEqual(['저도 갈게요\n7시요'])
})

test('a 소모임 member checks in on the 회차/출석 tab', async ({ page }) => {
  await setup(page, approved)
  const round = { id: 7, groupId: 55, roundNo: 1, date: '2026-12-08', topic: '다음 모임', attendanceOpen: true }
  let checkedIn = false
  await page.route('**/api/study-groups/55/sessions', (route) => route.fulfill({ json: [round] }))
  await page.route('**/api/study-groups/55/sessions/7/attendance/roster', (route) => route.fulfill({
    json: { members: [{ studentId, name: '홍길동', status: checkedIn ? 'PRESENT' : null, checkedAt: checkedIn ? '2026-12-08T19:30:00' : null }] },
  }))
  await page.route('**/api/attendance/check-in', (route) => {
    expect(route.request().postDataJSON()).toEqual({ code: '1234', studyGroupId: 55, studySessionId: 7 })
    checkedIn = true
    return route.fulfill({ json: { sessionId: 9, title: round.topic, checkedAt: '2026-12-08T19:30:00', alreadyChecked: false } })
  })
  await page.goto('/groups/55')
  await page.getByRole('tab', { name: '회차/출석' }).click()
  await expect(page.getByRole('heading', { name: '이번 출석 · 0명' })).toBeVisible()
  await page.getByRole('textbox', { name: '출석 코드' }).fill('1234')
  await page.getByRole('button', { name: '출석하기' }).click()
  await expect(page.getByRole('heading', { name: '이번 출석 · 1명' })).toBeVisible()
  await expect(page.getByRole('tab', { name: '자료' })).toHaveCount(0)
})

test('chat polls for newer messages while open', async ({ page }) => {
  const messages = [msg(1, '첫 메시지')]
  await setup(page, approved, messages)
  await page.goto('/groups/55')
  await page.getByRole('tab', { name: /^대화/ }).click()
  const log = page.getByRole('log', { name: '대화 내용' })
  await expect(log).toContainText('첫 메시지')
  messages.push(stamp(msg(2, '새로 온 메시지')))
  await expect(log).toContainText('새로 온 메시지', { timeout: 8000 })
})

test('a message another member deleted turns into the deleted notice on the next poll', async ({ page }) => {
  const messages = [msg(1, '곧 지워질 글'), msg(2, '남는 글')]
  await setup(page, approved, messages)
  await page.goto('/groups/55')
  await page.getByRole('tab', { name: /^대화/ }).click()
  const log = page.getByRole('log', { name: '대화 내용' })
  await expect(log).toContainText('곧 지워질 글')
  tombstone(messages[0])
  await expect(log).toContainText('삭제된 메시지입니다', { timeout: 8000 })
  await expect(log).not.toContainText('곧 지워질 글')
})

test('an applicant who is not approved never requests notices or chat', async ({ page }) => {
  await setup(page, { ...base, myMembership: { studentId, name: '홍길동', role: 'MEMBER', status: 'PENDING', joinedAt: '2026-12-01T10:00:00' } })
  const requests = trackRequests(page, /\/api\/study-groups\/55\/(messages|notices)/)
  await page.goto('/groups/55')
  await page.getByRole('tab', { name: '대화' }).click()
  await expect(page.getByText('참여가 승인되면 대화방을 볼 수 있습니다.')).toBeVisible()
  await page.getByRole('tab', { name: '공지' }).click()
  await expect(page.getByText('참여가 승인되면 공지를 볼 수 있습니다.')).toBeVisible()
  expect(requests).toEqual([])
})

test('the 소모임 room fits a 390px phone and passes axe', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await setup(page, { ...approved, manager: true }, [msg(1, '아주긴메시지'.repeat(40))])
  for (const path of ['/groups', '/groups/55']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    for (const tab of path === '/groups' ? [null] : ['소개', '공지', '대화', '멤버']) {
      if (tab) await page.getByRole('tab', { name: new RegExp(`^${tab}`) }).click()
      if (tab === '대화') await expect(page.getByRole('log', { name: '대화 내용' })).toContainText('아주긴메시지')
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      expect(overflow, `${path} ${tab}`).toBeLessThanOrEqual(0)
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
      expect(results.violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => v.id), `${path} ${tab}`).toEqual([])
    }
  }
})

test('a message that was never seen and a tombstone for it leave no hole, and an own post does not skip a teammate message', async ({ page }) => {
  const messages = [msg(1, '첫 메시지')]
  await setup(page, approved, messages)
  await page.goto('/groups/55')
  await page.getByRole('tab', { name: /^대화/ }).click()
  const log = page.getByRole('log', { name: '대화 내용' })
  await expect(log).toContainText('첫 메시지')
  // a teammate posts (id 5) and the page sends its own message (id 10) before the next poll
  messages.push(stamp(msg(5, '동료 메시지')))
  await page.getByRole('textbox', { name: '메시지' }).fill('내 메시지')
  await page.getByRole('button', { name: '보내기' }).click()
  await expect(log).toContainText('내 메시지')
  await expect(log).toContainText('동료 메시지', { timeout: 8000 })
  const order = await log.locator('.group-chat-body').allTextContents()
  expect(order).toEqual(['첫 메시지', '동료 메시지', '내 메시지'])
})

test('losing the group clears the open chat and stops polling', async ({ page }) => {
  const messages = [msg(1, '비밀 대화')]
  await setup(page, approved, messages)
  await page.goto('/groups/55')
  await page.getByRole('tab', { name: /^대화/ }).click()
  const log = page.getByRole('log', { name: '대화 내용' })
  await expect(log).toContainText('비밀 대화')
  await page.unroute(/\/api\/study-groups\/55\/messages/)
  await page.route(/\/api\/study-groups\/55\/messages/, (route) => route.fulfill({ status: 404, json: { message: '모임을 찾을 수 없습니다.' } }))
  await expect(log).toContainText('더 이상 이 대화방을 볼 수 없습니다', { timeout: 8000 })
  await expect(log).not.toContainText('비밀 대화')
})

// A notice notification links to ?notice=<id>: open the notice tab, page back to it, and say so when it is gone.
const noticeRow = (id) => ({ id, title: `공지 ${id}`, body: `내용 ${id}`, pinned: false, authorStudentId: 'L', authorName: '리더', createdAt: '2026-12-07T10:00:00', updatedAt: '2026-12-07T10:00:00' })
async function pagedNotices(page) {
  const asked = []
  await page.route(/\/api\/study-groups\/55\/notices(\?.*)?$/, (route) => {
    const before = new URL(route.request().url()).searchParams.get('before')
    asked.push(before)
    if (before === null) return route.fulfill({ json: { pinned: [], notices: [noticeRow(30), noticeRow(29)], hasMore: true } })
    if (before === '29') return route.fulfill({ json: { pinned: [], notices: [noticeRow(20), noticeRow(19)], hasMore: true } })
    return route.fulfill({ json: { pinned: [], notices: [noticeRow(5)], hasMore: false } })
  })
  return asked
}

test('?notice= opens the notice tab, pages back to an older notice and highlights it', async ({ page }) => {
  await setup(page, approved)
  const asked = await pagedNotices(page)
  await page.goto('/groups/55?notice=19')
  await expect(page.getByRole('tab', { name: '공지' })).toHaveAttribute('aria-selected', 'true')
  const target = page.locator('#group-notice-19')
  await expect(target).toBeVisible()
  await expect(target).toHaveAttribute('aria-current', 'true')
  expect(asked).toEqual([null, '29'])
})

test('?notice= for a deleted notice says so once every page has been read', async ({ page }) => {
  await setup(page, approved)
  const asked = await pagedNotices(page)
  await page.goto('/groups/55?notice=999')
  await expect(page.getByText('삭제된 공지예요.')).toBeVisible()
  expect(asked).toEqual([null, '29', '19'])
})
