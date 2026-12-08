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

async function setup(page, group, messages = []) {
  await mockOptionalApis(page)
  await asMember(page)
  const posted = []
  await page.route('**/api/study-groups?kind=CLUB', (route) => route.fulfill({ json: [{ ...group, unreadCount: 2 }] }))
  await page.route('**/api/study-groups/55', (route) => route.fulfill({ json: group }))
  await page.route('**/api/study-groups/55/notices', (route) => route.fulfill({ json: notices }))
  await page.route(/\/api\/study-groups\/55\/messages/, (route) => {
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON().body
      const created = msg(10 + posted.length, body, { authorStudentId: studentId, authorName: '홍길동' })
      posted.push(body)
      messages.push(created)
      return route.fulfill({ status: 201, json: created })
    }
    const after = Number(new URL(route.request().url()).searchParams.get('after') ?? 0)
    return route.fulfill({ json: { messages: messages.filter((item) => item.id > after), deletedIds: messages.filter((item) => item.deleted).map((item) => item.id), cursor: '2026-12-08T09:00:00' } })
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
  await expect(page.getByRole('tab', { name: '회차/출석' })).toHaveCount(0)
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

test('chat polls for newer messages while open', async ({ page }) => {
  const messages = [msg(1, '첫 메시지')]
  await setup(page, approved, messages)
  await page.goto('/groups/55')
  await page.getByRole('tab', { name: /^대화/ }).click()
  const log = page.getByRole('log', { name: '대화 내용' })
  await expect(log).toContainText('첫 메시지')
  messages.push(msg(2, '새로 온 메시지'))
  await expect(log).toContainText('새로 온 메시지', { timeout: 8000 })
})

test('a message another member deleted turns into the deleted notice on the next poll', async ({ page }) => {
  const messages = [msg(1, '곧 지워질 글'), msg(2, '남는 글')]
  await setup(page, approved, messages)
  await page.goto('/groups/55')
  await page.getByRole('tab', { name: /^대화/ }).click()
  const log = page.getByRole('log', { name: '대화 내용' })
  await expect(log).toContainText('곧 지워질 글')
  messages[0].deleted = true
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
