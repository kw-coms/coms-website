import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { asMember, mockAdminApis, mockOptionalApis } from './visualSupport.js'

const studentId = '2023000002'
const base = { id: 55, name: '보드게임 소모임', topicTags: [], status: 'RECRUITING', kind: 'CLUB', schedule: '매주 월 19:00', leaderName: '리더', description: '같이 놀아요', term: '2026 2학기', manager: false, interestSummary: { total: 0, levels: {}, slots: {} }, version: 1, joinMode: 'APPROVAL', scheduleDays: ['MON'], startTime: '19:00', level: 'BEGINNER', onlineUrl: 'https://meet.example.com/r' }
const member = { studentId, name: '홍길동', role: 'MEMBER', status: 'APPROVED', joinedAt: '2026-12-01T10:00:00' }
const day = '2026-12-20'

test('opening a 소모임 sends the custom options and https-only address', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  let posted = null
  await page.route('**/api/study-groups?kind=CLUB', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/study-groups', (route) => {
    if (route.request().method() !== 'POST') return route.fulfill({ json: [] })
    posted = route.request().postDataJSON()
    return route.fulfill({ status: 201, json: { ...base, myMembership: { ...member, role: 'LEADER' } } })
  })
  await page.route('**/api/study-groups/55', (route) => route.fulfill({ json: { ...base, myMembership: { ...member, role: 'LEADER' } } }))
  await page.route('**/api/study-groups/55/**', (route) => route.fulfill({ json: [] }))
  await page.goto('/groups')
  await page.getByRole('button', { name: '소모임 제안하기' }).click()
  const form = page.locator('form.study-group-form')
  await expect(form.getByText('만들면 바로 모집이 시작됩니다.')).toBeVisible()
  await form.getByLabel('이름').fill('보드게임 소모임')
  await form.getByLabel('소개').fill('같이 놀아요')
  await form.getByLabel('가입 방식').selectOption('OPEN')
  await form.getByLabel('수준').selectOption('BEGINNER')
  await form.getByRole('button', { name: '월요일' }).click()
  await form.getByLabel('시작 시각').fill('19:00')
  await form.getByLabel('온라인 주소').fill('http://insecure.example.com')
  await form.getByRole('button', { name: '모임 만들기' }).click()
  expect(posted).toBeNull()
  await form.getByLabel('온라인 주소').fill('https://meet.example.com/r')
  await form.getByRole('button', { name: '모임 만들기' }).click()
  await expect(page).toHaveURL(/\/groups\/55$/)
  expect(posted).toMatchObject({ kind: 'CLUB', joinMode: 'OPEN', level: 'BEGINNER', scheduleDays: ['MON'], startTime: '19:00', onlineUrl: 'https://meet.example.com/r' })
  expect(posted.roadmapNodeId).toBeUndefined()
})

test('an invite link in the address fragment asks first, joins once on the button and leaves no trace in the address', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  const joins = []
  const requested = []
  page.on('request', (request) => requested.push(request.url()))
  await page.route('**/api/study-groups/55', (route) => route.fulfill({ json: { ...base, joinMode: 'INVITE' } }))
  await page.route('**/api/study-groups/55/join', (route) => { joins.push(route.request().postDataJSON()); return route.fulfill({ json: { ...member } }) })
  await page.goto('/groups/55#invite=secretCode123')
  await expect(page.getByText('초대 링크로 들어오셨습니다.')).toBeVisible()
  await expect(page).toHaveURL(/\/groups\/55$/)
  expect(joins).toHaveLength(0)
  await page.getByRole('button', { name: '가입하기' }).click()
  await expect.poll(() => joins).toEqual([{ invite: 'secretCode123' }])
  expect(requested.filter((url) => url.includes('secretCode123'))).toEqual([])
})

test('a removed member sees the removal notice and no join button', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/api/study-groups/55', (route) => route.fulfill({ json: { ...base, joinMode: 'OPEN', myMembership: { ...member, status: 'REMOVED' } } }))
  await page.goto('/groups/55')
  await expect(page.getByText('리더가 멤버에서 제거했습니다.')).toBeVisible()
  await expect(page.getByRole('button', { name: /바로 참여|참여 신청/ })).toHaveCount(0)
})

const pollDetail = (extra) => ({ poll: { id: 9, title: '다음 모임', creatorName: '리더', mine: false, canDelete: false, dates: [day], startMinute: 1080, endMinute: 1140, slotMinutes: 30, participantCount: 1, answered: false, studyGroupId: 55, ...extra },
  participants: [{ name: '리더', mine: false, slots: '11' }] })

test('a group poll offers no club-calendar action even to calendar editors, and a confirmed poll is read-only', async ({ page }) => {
  await mockAdminApis(page)
  let detail = pollDetail({ confirmed: false })
  await page.route('**/api/meeting-polls', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/meeting-polls/9', (route) => route.fulfill({ json: detail }))
  await page.route('**/api/meeting-polls/9/availability', (route) => {
    detail = pollDetail({ confirmed: true })
    return route.fulfill({ status: 409, json: { message: '이미 일정이 확정된 투표입니다.' } })
  })
  await page.goto('/meet/9')
  await expect(page.getByRole('heading', { name: '내 가능 시간' })).toBeVisible()
  await expect(page.getByRole('button', { name: /캘린더에 등록/ })).toHaveCount(0)
  await page.getByRole('button', { name: '내 시간 저장' }).click()
  // the 409 reloads the poll, which is now confirmed: the grid is inert and saving is off
  await expect(page.getByText('일정이 확정되어 더는 바꿀 수 없습니다.')).toBeVisible()
  await expect(page.getByRole('button', { name: /내 시간 저장|저장됨/ })).toBeDisabled()
})

test('an ordinary /meet poll still offers the calendar action to calendar editors', async ({ page }) => {
  await mockAdminApis(page)
  await page.route('**/api/meeting-polls', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/meeting-polls/5', (route) => route.fulfill({ json: pollDetail({ id: 5, studyGroupId: null }) }))
  await page.goto('/meet/5')
  await expect(page.getByRole('button', { name: /캘린더에 등록/ }).first()).toBeVisible()
})

test('a leader makes a date poll, confirms a time and the next-meeting card shows it', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  const group = { ...base, manager: true, leader: true, leaderStudentId: studentId, myMembership: { ...member, role: 'LEADER' } }
  let events = []
  let polls = []
  let created = null
  let confirmed = null
  await page.route('**/api/study-groups/55', (route) => route.fulfill({ json: group }))
  await page.route('**/api/study-groups/55/notices', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/study-groups/55/events', (route) => route.fulfill({ json: events }))
  await page.route('**/api/study-groups/55/polls', (route) => {
    if (route.request().method() === 'POST') {
      created = route.request().postDataJSON()
      polls = [{ id: 9, title: created.title, dates: created.dates, startMinute: created.startMinute, endMinute: created.endMinute, slotMinutes: 30, participantCount: 0, answered: false, confirmed: false }]
      return route.fulfill({ status: 201, json: { poll: polls[0], participants: [] } })
    }
    return route.fulfill({ json: polls })
  })
  await page.route('**/api/study-groups/55/polls/9/confirm', (route) => {
    confirmed = route.request().postDataJSON()
    events = [{ id: 1, title: '다음 모임 언제', startsAt: `${day}T19:30:00`, place: '동아리방', pollId: 9 }]
    polls = [{ ...polls[0], confirmed: true }]
    return route.fulfill({ status: 201, json: events[0] })
  })
  await page.goto('/groups/55')
  await page.getByRole('tab', { name: '일정' }).click()
  await page.getByLabel('제목').fill('다음 모임 언제')
  await page.getByLabel('후보 날짜').fill(day)
  await page.getByRole('button', { name: '날짜 추가' }).click()
  await page.getByRole('button', { name: '투표 만들기' }).click()
  // The click resolves before the POST reaches the route handler, so wait for it (as `confirmed` is waited for below);
  // a plain expect read null on a slow CI shard (#797, 2026-12-21).
  await expect.poll(() => created).toMatchObject({ title: '다음 모임 언제', dates: [day], startMinute: 1080, endMinute: 1260 })
  await expect(page.getByRole('link', { name: '투표하러 가기' })).toHaveAttribute('href', '/meet/9')
  await page.getByLabel('시작 시각').selectOption('1170')
  await page.getByLabel('장소').fill('동아리방')
  await page.getByRole('button', { name: '이 시간으로 확정' }).click()
  await expect.poll(() => confirmed).toMatchObject({ date: day, startMinute: 1170, place: '동아리방' })
  await expect(page.getByRole('region', { name: '다음 모임' })).toContainText('12월 20일 19:30')
})

test('the create form and schedule tab fit a 390px phone and pass axe', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockOptionalApis(page)
  await asMember(page)
  const group = { ...base, manager: true, leader: true, leaderStudentId: studentId, myMembership: { ...member, role: 'LEADER' }, inviteCode: 'abc' }
  await page.route('**/api/study-groups?kind=CLUB', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/study-groups/55', (route) => route.fulfill({ json: { ...group, joinMode: 'INVITE' } }))
  await page.route('**/api/study-groups/55/**', (route) => route.fulfill({ json: [] }))
  const check = async (label) => {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow, label).toBeLessThanOrEqual(0)
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
    expect(results.violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => v.id), label).toEqual([])
  }
  await page.goto('/groups')
  await page.getByRole('button', { name: '소모임 제안하기' }).click()
  await expect(page.getByLabel('가입 방식')).toBeVisible()
  await check('create form')
  await page.goto('/groups/55')
  await page.getByRole('tab', { name: '일정' }).click()
  await expect(page.getByRole('heading', { name: '날짜 투표 만들기' })).toBeVisible()
  await check('schedule tab')
  await page.getByRole('tab', { name: '관리' }).click()
  await expect(page.getByRole('heading', { name: '초대 링크' })).toBeVisible()
  await check('manage tab')
})
