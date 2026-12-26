import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { asMember, mockOptionalApis } from './visualSupport.js'

const studentId = '2023000002'
const profileId = 'h3n8vw5r2c'
const kst = (days = 0) => new Date(Date.now() + days * 86400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' })
const membership = (role = 'MEMBER', status = 'APPROVED') => ({ studentId, name: '홍길동', role, status, joinedAt: '2026-12-01T10:00:00' })
const study = (extra = {}) => ({
  id: 42, kind: 'STUDY', name: '알고리즘 스터디', description: '매주 한 단원씩 풉니다.', topicTags: ['알고리즘'], term: '2026 2학기', schedule: '매주 화 19:00', place: '동아리방',
  capacity: 8, status: 'ACTIVE', manager: false, leader: false, coLeader: false, leaderName: '김리더', leaderProfileId: 'lead', coLeaders: [{ name: '박공동', profileId: 'co' }], joinMode: 'APPROVAL',
  level: 'BEGINNER', audience: '파이썬 문법은 알지만\n알고리즘은 처음인 분', preparation: '노트북', materialsOpen: false,
  interestSummary: { total: 0, levels: {}, slots: {} }, myMembership: null, version: 1, ...extra,
})
const asLeader = { manager: true, leader: true, myMembership: membership('LEADER') }
const asCoLeader = { manager: true, coLeader: true, myMembership: membership('CO_LEADER') }
const round = (extra = {}) => ({ id: 7, groupId: 42, roundNo: 1, date: kst(-1), topic: '그래프', notes: '3장 읽기', attendanceOpen: false, attendanceSessionId: 70, version: 1, log: null, ...extra })
const entries = [
  { id: 8, roundNo: 2, date: kst(-1), topic: '최단 경로', log: '다익스트라를 구현했어요.\nhttps://example.com/solve javascript:alert(1)', presentCount: 5, materialCount: 1 },
  { id: 7, roundNo: 1, date: '2025-11-04', topic: '그래프', log: null, presentCount: null, materialCount: 0 },
]
const people = [
  { studentId, name: '홍길동', role: 'LEADER', status: 'APPROVED', joinedAt: '2026-12-01T10:00:00' },
  { studentId: 'p1', name: '박공동', role: 'CO_LEADER', status: 'APPROVED', joinedAt: '2026-12-01T10:00:00' },
  { studentId: 'p2', name: '이멤버', role: 'MEMBER', status: 'APPROVED', joinedAt: '2026-12-01T10:00:00' },
  { studentId: 'p3', name: '최신청', role: 'MEMBER', status: 'PENDING', joinedAt: '2026-12-01T10:00:00' },
]

/** Whom an officer can find; two of them share a name. */
const directory = [
  { studentId: 'p2', name: '이멤버', generation: '61', fullMember: true },
  { studentId: 'p3', name: '최신청', generation: '61', fullMember: true },
  { studentId: 'n1', name: '한새봄', generation: '60', fullMember: true },
  { studentId: 'n2', name: '한새봄', generation: '61', fullMember: true },
  { studentId: 'n3', name: '한준회', generation: null, fullMember: false },
]

/** A study over a small in-memory server; returns every request it got as [method, path, body]. */
async function open(page, group, { sessions = [], log = [], members = people, materials = [], participants = [], permissions, refuse } = {}) {
  await mockOptionalApis(page)
  await asMember(page)
  if (permissions) await page.route('**/api/permissions/me', (route) => route.fulfill({ json: { role: 'OFFICER', permissions } }))
  const sent = []
  await page.route('**/api/study-groups/42', (route) => {
    const request = route.request()
    if (request.method() === 'PUT') { sent.push(['PUT', '', request.postDataJSON()]); group = { ...group, ...request.postDataJSON() } }
    return route.fulfill({ json: group })
  })
  await page.route('**/api/study-groups/42/**', (route) => {
    const request = route.request()
    const method = request.method()
    const path = new URL(request.url()).pathname.replace('/api/study-groups/42/', '')
    const body = request.postDataJSON()
    sent.push([method, path, body])
    if (path === 'log') return route.fulfill({ json: log })
    if (path === 'participants') return route.fulfill({ json: participants })
    if (path === 'join') { group = { ...group, materialsOpen: false, myMembership: membership('MEMBER', 'PENDING') }; return route.fulfill({ json: group.myMembership }) }
    if (path === 'sessions') return route.fulfill({ json: sessions })
    if (/^sessions\/\d+$/.test(path)) {
      const id = Number(path.split('/')[1])
      if (method === 'PUT') sessions = sessions.map((item) => (item.id === id ? { ...item, ...body, version: 2 } : item))
      return route.fulfill({ json: sessions.find((item) => item.id === id) })
    }
    if (path.endsWith('attendance/close')) { sessions = sessions.map((item) => ({ ...item, attendanceOpen: false })); return route.fulfill({ json: sessions[0] }) }
    if (path.endsWith('roster')) return route.fulfill({ json: { members: [] } })
    if (path === 'notices') return route.fulfill({ json: { pinned: [], notices: [], hasMore: false } })
    if (path === 'member-candidates') {
      const query = new URL(request.url()).searchParams.get('query')
      return route.fulfill({ json: directory.filter((item) => item.name.includes(query) || item.studentId.includes(query)) })
    }
    if (path === 'members' && method === 'POST') {
      if (refuse) return route.fulfill({ status: 409, json: { message: refuse } })
      const { name } = directory.find((item) => item.studentId === body.studentId)
      const row = { studentId: body.studentId, name, role: 'MEMBER', status: 'APPROVED', joinedAt: '2026-12-26T10:00:00' }
      members = [...members.filter((item) => item.studentId !== body.studentId), row]
      return route.fulfill({ json: row })
    }
    if (path === 'members') return route.fulfill({ json: members })
    if (path.endsWith('/co-leader')) {
      members = members.map((item) => (path.includes(`/${item.studentId}/`) ? { ...item, role: body.coLeader ? 'CO_LEADER' : 'MEMBER' } : item))
      return route.fulfill({ json: members[2] })
    }
    if (path === 'materials-open') { group = { ...group, materialsOpen: body.open }; return route.fulfill({ json: group }) }
    if (path === 'leader') { group = { ...group, manager: false, leader: false, myMembership: membership() }; return route.fulfill({ json: group }) }
    return route.fulfill({ json: [] })
  })
  await page.route(/\/api\/files(\?.*)?$/, (route) => { sent.push([route.request().method(), 'files', null]); return route.fulfill({ json: materials }) })
  await page.route(/\/api\/files\/\d+\/round$/, (route) => {
    const id = Number(new URL(route.request().url()).pathname.split('/')[3])
    const body = route.request().postDataJSON()
    sent.push([route.request().method(), `files/${id}/round`, body])
    materials = materials.map((item) => (item.id === id ? { ...item, ...body } : item))
    return route.fulfill({ json: materials.find((item) => item.id === id) })
  })
  return sent
}
const fits = async (page, label) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), label).toBeLessThanOrEqual(0)
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(results.violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => v.id), label).toEqual([])
}

test('the list says who runs a study, how far it is and what I took part in; finished ones stand by term', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockOptionalApis(page)
  await asMember(page)
  const card = (id, name, extra) => ({ id, name, kind: 'STUDY', topicTags: [], schedule: '매주 화 19:00', leaderName: '김리더', status: 'ACTIVE', joinMode: 'APPROVAL', capacity: 8, memberCount: 5, roundsDone: 0, coLeaders: [], ...extra })
  await page.route('**/api/study-groups', (route) => route.fulfill({ json: [
    card(1, '내 스터디 하나', { myStatus: 'APPROVED', myAttendance: { attended: 3, eligible: 4 } }),
    card(2, '웹 스터디', { level: 'BEGINNER', roundsDone: 4, coLeaders: [{ name: '박공동', generation: '61' }] }),
    card(3, '옛 스터디', { status: 'ENDED', term: '2025 2학기', roundsDone: 9, myStatus: 'APPROVED', myAttendance: { attended: 7, eligible: 9 } }),
    card(4, '요즘 스터디', { status: 'ENDED', term: '2026 1학기' }),
    card(5, '준비 스터디', { hidden: true }),
  ] }))
  await page.goto('/study/groups')
  const running = page.getByRole('region', { name: '진행 중' })
  await expect(running).toContainText('김리더 · 공동 61기 박공동')
  await expect(running).toContainText('입문 · 4회차 진행 · 멤버 5명 · 남은 자리 3')
  await expect(running).not.toContainText('출석')
  // Whoever still sees a hidden study is told that others do not.
  await expect(running.getByRole('article').filter({ hasText: '준비 스터디' })).toContainText('숨김 · 진행 중')
  await expect(running.getByRole('article').filter({ hasText: '웹 스터디' })).not.toContainText('숨김')
  await expect(running).toContainText('참여하면 이름이 정회원에게 보여요.')
  await expect(page.getByRole('region', { name: '내 스터디' })).toContainText('내 출석 3/4')
  const ended = page.getByRole('region', { name: '끝난 스터디' })
  await expect(ended.getByRole('heading', { level: 3 })).toHaveText(['2026 1학기', '2025 2학기'])
  await expect(ended.getByRole('article').filter({ hasText: '옛 스터디' })).toContainText('참여했어요 · 내 출석 7/9')
  await expect(ended.getByRole('article').filter({ hasText: '요즘 스터디' })).not.toContainText('참여했어요')
  await expect(ended).not.toContainText('남은 자리')
  await expect(ended.getByRole('button')).toHaveCount(0)
  await fits(page, 'list')
})

test('a member outside the study reads what it is and its log, and nothing meant for the members', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const sent = await open(page, study(), { log: entries })
  await page.goto('/study/groups/42')
  const facts = page.locator('.study-group-details').first()
  await expect(facts.locator('dt')).toHaveText(['난이도', '추천 대상', '참여 준비', '일정', '장소', '스터디장', '공동 스터디장', '정원'])
  await expect(facts).toContainText('입문')
  await expect(facts).toContainText('박공동')
  const log = page.getByRole('region', { name: '스터디 일지' })
  await expect(log.getByRole('heading', { level: 3 })).toHaveText(['2회 · 최단 경로', '1회 · 그래프'])
  await expect(log).toContainText('출석 5명 · 자료 1개')
  await expect(log).toContainText('2025년 11월 4일 (화)')
  await expect(log.getByRole('link')).toHaveText(['https://example.com/solve'])
  await expect(log.getByRole('button')).toHaveCount(0)
  await expect(page.getByRole('tab')).toHaveCount(0)
  // The study keeps its files, and the rooms of the members are not even asked for.
  expect(sent.filter(([, path]) => path !== 'log' && path !== 'participants')).toEqual([])
  await fits(page, 'outside')
})

test('opened files are listed in the log for reading only', async ({ page }) => {
  await open(page, study({ materialsOpen: true, status: 'ENDED' }), { log: entries, materials: [
    { id: 1, title: '발표 자료', originalName: '1.pdf', studyGroupId: 42, studySessionId: 8, byLeader: true, uploaderProfileId: 'lead', uploaderName: '김리더' },
    { id: 2, title: '내가 올린 것', originalName: '2.pdf', studyGroupId: 42, studySessionId: 8, byLeader: false, uploaderProfileId: profileId, uploaderName: '홍길동' },
  ] })
  await page.goto('/study/groups/42')
  const log = page.getByRole('region', { name: '스터디 일지' })
  await expect(log.getByRole('button', { name: '발표 자료 다운로드' })).toBeVisible()
  await expect(log.getByRole('button', { name: '내가 올린 것 다운로드' })).toBeVisible()
  await expect(page.getByRole('button', { name: /삭제|올리기|신청|바로 참여/ })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: /수요조사/ })).toHaveCount(0)
})

test('an empty log says what will come, and an associate is told who reads it without asking the server', async ({ page }) => {
  await open(page, study({ status: 'RECRUITING' }))
  await page.goto('/study/groups/42')
  await expect(page.getByText('아직 진행한 회차가 없어요. 모임을 하고 나면 여기에 기록이 쌓여요.')).toBeVisible()

  const sent = await open(page, study())
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: { id: 5, studentId, profileId, name: '홍길동', role: 'ASSOCIATE', emailVerified: true } }))
  await page.goto('/study/groups/42')
  await expect(page.getByText('정회원이 되면 회차마다 한 일을 볼 수 있어요.')).toBeVisible()
  await expect(page.getByRole('heading', { name: /참여한 사람/ })).toHaveCount(0)
  expect(sent.filter(([, path]) => path === 'log' || path === 'participants')).toEqual([])
})

const tookPart = [
  { name: '김리더', role: 'LEADER', profileId: 'lead', generation: '60' },
  { name: '박공동', role: 'CO_LEADER', profileId: 'co', generation: '61' },
  { name: '이멤버', role: 'MEMBER', profileId: 'mem', generation: '61' },
]

test('a member outside the study sees who took part, by generation and role, and is told their own name will show', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, study(), { participants: tookPart })
  await page.goto('/study/groups/42')
  const list = page.getByRole('region', { name: '참여한 사람 · 3명' })
  await expect(list.getByRole('listitem')).toHaveText(['60기 김리더스터디장', '61기 박공동공동 스터디장', '61기 이멤버'])
  await expect(list.getByRole('link', { name: '61기 이멤버' })).toHaveAttribute('href', '/members/mem')
  expect((await list.getByRole('link').first().boundingBox()).height).toBeGreaterThanOrEqual(44)
  await expect(page.getByRole('button', { name: '참여 신청' })).toBeVisible()
  await expect(page.getByText('참여하면 이름이 정회원에게 보여요.')).toBeVisible()
  await fits(page, 'participants')

  await open(page, study({ status: 'ENDED' }), { participants: tookPart })
  await page.goto('/study/groups/42')
  await expect(page.getByRole('region', { name: '참여한 사람 · 3명' })).toBeVisible()
  await expect(page.getByText('참여하면 이름이 정회원에게 보여요.')).toHaveCount(0)
})

test('a proposal asks for neither the log nor the names, and its leader cannot open files yet', async ({ page }) => {
  const sent = await open(page, study({ status: 'PROPOSED' }), { log: entries, participants: tookPart })
  await page.goto('/study/groups/42')
  await expect(page.getByRole('heading', { name: '모임 소개' })).toBeVisible()
  await expect(page.getByRole('heading', { name: /수요조사/ })).toBeVisible()
  await expect(page.getByRole('heading', { name: /스터디 일지|참여한 사람/ })).toHaveCount(0)
  expect(sent).toEqual([])

  await open(page, study({ ...asLeader, status: 'PROPOSED' }))
  await page.goto('/study/groups/42')
  await page.getByRole('button', { name: '관리', exact: true }).click()
  await expect(page.getByText('현재 제안')).toBeVisible()
  await expect(page.getByText('참여하면 이름이 정회원에게 보여요.')).toBeVisible()
  await expect(page.getByRole('heading', { name: '회차 자료 공개' })).toHaveCount(0)
})

test('once the files are closed again the log drops the titles it had read', async ({ page }) => {
  await open(page, study({ materialsOpen: true }), { log: entries, materials: [{ id: 1, title: '발표 자료', originalName: '1.pdf', studyGroupId: 42, studySessionId: 8, byLeader: true }] })
  await page.goto('/study/groups/42')
  const log = page.getByRole('region', { name: '스터디 일지' })
  await expect(log.getByRole('button', { name: '발표 자료 다운로드' })).toBeVisible()
  // The answer after applying says the leader has closed the files meanwhile.
  await page.getByRole('button', { name: '참여 신청' }).click()
  await expect(page.getByText('참여 승인을 기다리는 중입니다.')).toBeVisible()
  await expect(log.getByRole('button', { name: '발표 자료 다운로드' })).toHaveCount(0)
  await expect(log).toContainText('2회 · 최단 경로')
})

test('whoever manages the study moves a loose file into a round and is told who will read it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const materials = [
    { id: 1, title: '첫 자료', originalName: '1.pdf', studyGroupId: 42, studySessionId: null, byLeader: true },
    { id: 2, title: '회차 자료', originalName: '2.pdf', studyGroupId: 42, studySessionId: 7, byLeader: true },
  ]
  const sessions = [round(), round({ id: 8, roundNo: 2, topic: '트리' })]
  const sent = await open(page, study({ ...asCoLeader, materialsOpen: true }), { sessions, materials })
  await page.goto('/study/groups/42?tab=rounds')
  const loose = page.getByRole('region', { name: '회차 없는 자료' })
  await expect(page.getByRole('button', { name: /회차로 옮기기/ })).toHaveCount(1)
  await loose.getByRole('button', { name: '첫 자료 회차로 옮기기' }).click()
  const form = loose.getByRole('form', { name: '첫 자료 회차로 옮기기' })
  await expect(form.getByText('정회원 모두가 볼 수 있어요. 올린 사람 이름도 보여요.')).toBeVisible()
  await expect(form.getByRole('button', { name: '옮기기' })).toBeDisabled()
  await fits(page, 'move')
  await form.getByLabel('옮길 회차').selectOption({ label: '2회 · 트리' })
  await form.getByRole('button', { name: '옮기기' }).click()
  await expect(page.getByRole('article', { name: '2회 · 트리' }).getByRole('button', { name: '첫 자료 다운로드' })).toBeVisible()
  await expect(loose.getByRole('button', { name: '첫 자료 다운로드' })).toHaveCount(0)
  expect(sent.filter(([, path]) => path.startsWith('files/'))).toEqual([['PATCH', 'files/1/round', { studySessionId: 8 }]])

  // Closed files keep their readers, so nothing is announced; an ordinary member cannot move anything.
  await open(page, study(asLeader), { sessions, materials })
  await page.goto('/study/groups/42?tab=rounds')
  await loose.getByRole('button', { name: '첫 자료 회차로 옮기기' }).click()
  await expect(form).toBeVisible()
  await expect(form.getByText(/정회원 모두가/)).toHaveCount(0)
  await open(page, study({ myMembership: membership() }), { sessions, materials })
  await page.goto('/study/groups/42?tab=rounds')
  await expect(loose.getByRole('button', { name: '첫 자료 다운로드' })).toBeVisible()
  await expect(page.getByRole('button', { name: /회차로 옮기기/ })).toHaveCount(0)
})

test('an opened study file has no recommend, edit or delete button in the archive for whoever only reads it', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  const file = (id, readOnly) => ({ id, title: `자료 ${id}`, originalName: `${id}.pdf`, mimeType: 'application/pdf', fileSize: 10, category: 'GENERAL', visibility: 'GROUP', studyGroupId: 42, studySessionId: 8,
    uploadedBy: studentId, uploaderName: '홍길동', viewCount: 0, upvotes: 2, myVote: 0, uploadedAt: '2026-12-20T10:00:00', attachments: [], readOnly })
  await page.route('**/api/files', (route) => route.fulfill({ json: [file(1, true), file(2, false)] }))
  await page.goto('/resources/1')
  await expect(page.getByRole('heading', { name: '자료 1' })).toBeVisible()
  await expect(page.getByRole('link', { name: '다운로드' })).toBeVisible()
  await expect(page.getByRole('button', { name: /추천|수정|삭제/ })).toHaveCount(0)
  await page.goto('/resources/2')
  for (const name of [/추천/, '수정', /삭제/]) await expect(page.getByRole('button', { name })).toBeVisible()
})

test('after attendance closes a co-leader writes what was done, and the members read it in the round', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const sent = await open(page, study(asCoLeader), { sessions: [round({ attendanceOpen: true, attendanceCode: '1234', homework: '1920 풀기', homeworkDoneCount: 1, homeworkTotal: 3 })] })
  await page.goto('/study/groups/42?tab=rounds')
  const card = page.getByRole('article', { name: '1회 · 그래프' })
  await expect(card.getByRole('button', { name: '제출 현황' })).toBeVisible()
  // A co-leader has homework of their own.
  await expect(card.getByRole('button', { name: '완료', exact: true })).toBeVisible()
  await expect(card.getByRole('button', { name: '한 일 쓰기' })).toHaveCount(0)
  await card.getByRole('button', { name: '출석 마감' }).click()
  await card.getByRole('button', { name: '한 일 쓰기' }).click()
  const form = page.getByRole('form', { name: '회차 수정' })
  const field = form.getByLabel('한 일')
  await expect(field).toBeFocused()
  await expect(form.getByText('정회원이면 누구나 읽을 수 있어요.')).toBeVisible()
  await fits(page, 'form')
  await field.fill('BFS를 함께 풀었어요.')
  await form.getByRole('button', { name: '저장', exact: true }).click()
  await expect(card).toContainText('BFS를 함께 풀었어요.')
  await expect(card.getByRole('button', { name: '한 일 쓰기' })).toHaveCount(0)
  expect(sent.find(([method, path]) => method === 'PUT' && path === 'sessions/7')[2]).toMatchObject({ log: 'BFS를 함께 풀었어요.', notes: '3장 읽기', topic: '그래프', version: 1 })
})

test('a member sees no button to write the log, and a round that has not come has no field for it', async ({ page }) => {
  await open(page, study({ myMembership: membership() }), { sessions: [round({ log: 'BFS를 함께 풀었어요.' }), round({ id: 8, roundNo: 2, topic: '트리' })] })
  await page.goto('/study/groups/42?tab=rounds')
  await expect(page.getByRole('article', { name: '1회 · 그래프' })).toContainText('BFS를 함께 풀었어요.')
  await expect(page.getByRole('button', { name: '한 일 쓰기' })).toHaveCount(0)

  await open(page, study(asLeader), { sessions: [round({ id: 9, roundNo: 3, date: kst(3), topic: '정렬', attendanceSessionId: null })] })
  await page.goto('/study/groups/42?tab=rounds')
  await page.getByRole('button', { name: '회차 수정' }).click()
  const form = page.getByRole('form', { name: '회차 수정' })
  await expect(form.getByLabel('한 일')).toHaveCount(0)
  await form.getByLabel('날짜').fill(kst(-2))
  await expect(form.getByLabel('한 일')).toBeVisible()
})

test('the leader appoints and dismisses a co-leader and hands the study over after a question', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const sent = await open(page, study(asLeader))
  await page.goto('/study/groups/42?tab=members')
  const row = (name) => page.locator('.study-group-member').filter({ hasText: name })
  await expect(row('박공동')).toContainText('공동 스터디장')
  await expect(row('최신청').getByRole('button')).toHaveText(['승인', '거절'])
  await fits(page, 'members')
  await row('이멤버').getByRole('button', { name: '공동 스터디장 지정' }).click()
  await expect(row('이멤버').getByRole('button', { name: '공동 스터디장 해제' })).toBeVisible()
  await row('박공동').getByRole('button', { name: '공동 스터디장 해제' }).click()
  await expect(row('박공동').getByRole('button', { name: '공동 스터디장 지정' })).toBeVisible()
  expect(sent.filter(([, path]) => path.endsWith('co-leader'))).toEqual([['PUT', 'members/p2/co-leader', { coLeader: true }], ['PUT', 'members/p1/co-leader', { coLeader: false }]])
  await page.getByLabel('스터디장 넘기기').selectOption({ label: '이멤버' })
  await page.getByRole('button', { name: '넘기기', exact: true }).click()
  expect(sent.some(([, path]) => path === 'leader')).toBe(false)
  await page.locator('.coms-confirm-card').getByRole('button', { name: '넘기기', exact: true }).click()
  await expect(page.getByLabel('스터디장 넘기기')).toHaveCount(0)
  expect(sent.find(([, path]) => path === 'leader')).toEqual(['PUT', 'leader', { studentId: 'p2' }])
})

test('an officer finds members by name and puts them in, one after another', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const sent = await open(page, study({ manager: true }), { permissions: ['activity.write'] })
  await page.goto('/study/groups/42?tab=members')
  const field = page.getByLabel('멤버 추가')
  const found = page.getByRole('list', { name: '찾은 회원' }).getByRole('listitem')
  await field.fill('한')
  await expect(found).toHaveCount(0)
  await field.fill('한새봄')
  await expect(found).toHaveCount(2)
  await expect(page.getByText('2명을 찾았어요.')).toBeVisible()
  await expect(found.first()).toContainText('n1')
  await fits(page, 'member add')
  await found.getByRole('button', { name: '61기 한새봄 추가' }).click()
  await expect(page.getByText('61기 한새봄님을 넣었어요.')).toBeVisible()
  await expect(page.locator('.study-group-member').filter({ hasText: '한새봄' })).toHaveCount(1)
  await expect(field).toBeFocused()
  await expect(field).toHaveValue('')
  // Someone who applied is let in the same way; a member and an associate have no button.
  await field.fill('최신청')
  await found.getByRole('button', { name: '61기 최신청 추가' }).click()
  await expect(page.getByRole('button', { name: '승인', exact: true })).toHaveCount(0)
  await field.fill('이멤버')
  await expect(found).toHaveText(/이미 멤버예요/)
  await field.fill('한준회')
  await expect(found).toHaveText(/정회원만 넣을 수 있어요/)
  await expect(found.getByRole('button')).toHaveCount(0)
  await field.fill('없는사람')
  await expect(page.getByText('일치하는 회원이 없어요.')).toBeVisible()
  expect(sent.filter(([method, path]) => method === 'POST' && path === 'members').map(([, , body]) => body)).toEqual([{ studentId: 'n2' }, { studentId: 'p3' }])
})

test('a refused member stays in the search with the reason, and only officers get the field', async ({ page }) => {
  await open(page, study(asLeader))
  await page.goto('/study/groups/42?tab=members')
  await expect(page.locator('.study-group-member').first()).toBeVisible()
  await expect(page.getByLabel('멤버 추가')).toHaveCount(0)

  await open(page, study({ manager: true }), { permissions: ['activity.write'], refuse: '스터디 정원이 찼습니다.' })
  await page.goto('/study/groups/42?tab=members')
  await page.getByLabel('멤버 추가').fill('한새봄')
  await page.getByRole('button', { name: '60기 한새봄 추가' }).click()
  await expect(page.getByRole('alert')).toHaveText('스터디 정원이 찼습니다.')
  await expect(page.getByLabel('멤버 추가')).toHaveValue('한새봄')
  await expect(page.getByLabel('멤버 추가')).toBeFocused()

  await open(page, study({ manager: true, status: 'PROPOSED' }), { permissions: ['activity.write'] })
  await page.goto('/study/groups/42?tab=members')
  await expect(page.locator('.study-group-member').first()).toBeVisible()
  await expect(page.getByLabel('멤버 추가')).toHaveCount(0)
})

test('a co-leader manages members but not the roles, the end or who reads the files', async ({ page }) => {
  await open(page, study(asCoLeader))
  await page.goto('/study/groups/42?tab=members')
  const row = (name) => page.locator('.study-group-member').filter({ hasText: name })
  await expect(row('최신청').getByRole('button')).toHaveText(['승인', '거절'])
  await expect(row('이멤버').getByRole('button')).toHaveText(['내보내기'])
  await expect(row('박공동').getByRole('button')).toHaveCount(0)
  await expect(page.getByLabel('스터디장 넘기기')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: '과목별 학습 진도' })).toBeVisible()
  await page.getByRole('button', { name: '관리', exact: true }).click()
  await expect(page.getByRole('button', { name: '스터디 정보 수정' })).toBeVisible()
  await expect(page.getByRole('heading', { name: '회차 자료 공개' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '스터디 종료' })).toHaveCount(0)
})

test('the leader edits the introduction and opens the files of the rounds; the upload form says who reads them', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const sent = await open(page, study(asLeader), { sessions: [round()] })
  await page.goto('/study/groups/42?tab=rounds')
  const card = page.getByRole('article', { name: '1회 · 그래프' })
  await card.getByRole('button', { name: '파일 올리기' }).click()
  await expect(card.getByText('스터디 멤버와 운영진만 볼 수 있어요.')).toBeVisible()
  await page.getByRole('button', { name: '관리', exact: true }).click()
  await page.getByRole('button', { name: '스터디 정보 수정' }).click()
  await page.getByLabel('난이도').selectOption('INTERMEDIATE')
  await expect(page.getByLabel('추천 대상')).toHaveValue('파이썬 문법은 알지만\n알고리즘은 처음인 분')
  await page.getByLabel('참여 준비').fill('백준 계정')
  await fits(page, 'manage')
  await page.getByRole('button', { name: '정보 저장' }).click()
  await expect(page.getByRole('button', { name: '스터디 정보 수정' })).toBeVisible()
  expect(sent.find(([method, path]) => method === 'PUT' && path === '')[2]).toMatchObject({ level: 'INTERMEDIATE', audience: '파이썬 문법은 알지만\n알고리즘은 처음인 분', preparation: '백준 계정', version: 1 })
  await page.getByRole('button', { name: '정회원에게 공개' }).click()
  await expect(page.getByRole('button', { name: '멤버만 보기' })).toBeVisible()
  await expect(card.getByText('정회원 모두가 볼 수 있어요. 올린 사람 이름도 보여요.')).toBeVisible()
  await expect(page.getByText('정회원이면 누구나 회차에 올린 파일을 볼 수 있어요. 올린 사람 이름도 보여요.')).toBeVisible()
  // A file without a round is never opened.
  const loose = page.getByRole('region', { name: '회차 없는 자료' })
  await loose.getByRole('button', { name: '파일 올리기' }).click()
  await expect(loose.getByText('스터디 멤버와 운영진만 볼 수 있어요.')).toBeVisible()
})

test('a proposal says who the study is for; a 소모임 has no such fields', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  let posted = null
  await page.route('**/api/study-groups', (route) => {
    if (route.request().method() !== 'POST') return route.fulfill({ json: [] })
    posted = route.request().postDataJSON()
    return route.fulfill({ status: 201, json: study(asLeader) })
  })
  await page.route('**/api/study-groups/42**', (route) => route.fulfill({ json: study(asLeader) }))
  await page.goto('/study/groups')
  await expect(page.getByText('아직 스터디 모임이 없습니다. 제안하기를 눌러 첫 스터디를 열어 보세요.')).toBeVisible()
  await page.getByRole('button', { name: '스터디 제안하기' }).click()
  const form = page.locator('form.study-group-form')
  await form.getByLabel('이름').fill('웹 스터디')
  await form.getByLabel('소개').fill('함께 만들어요')
  await form.getByLabel('난이도').selectOption('BEGINNER')
  await form.getByLabel('추천 대상').fill('처음인 분')
  await form.getByLabel('참여 준비').fill('노트북')
  await form.getByLabel('종류').selectOption('CLUB')
  await expect(form.getByLabel('추천 대상')).toHaveCount(0)
  await expect(form.getByLabel('참여 준비')).toHaveCount(0)
  await expect(form.getByText('참여하면 이름이 정회원에게 보여요.')).toHaveCount(0)
  await form.getByLabel('종류').selectOption('STUDY')
  await expect(form.getByText('참여하면 이름이 정회원에게 보여요.')).toBeVisible()
  await form.getByRole('button', { name: '제안 등록' }).click()
  await expect.poll(() => posted).toMatchObject({ kind: 'STUDY', level: 'BEGINNER', audience: '처음인 분', preparation: '노트북' })
})

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

test('a card and a page wear the picture of the group, or its colour and first letters', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockOptionalApis(page)
  await asMember(page)
  const card = (id, name, extra) => ({ id, name, kind: 'STUDY', topicTags: [], schedule: '매주 화 19:00', leaderName: '김리더', status: 'ACTIVE', memberCount: 5, coLeaders: [], ...extra })
  const picture = { small: '/api/study-groups/42/picture?v=1&size=480', large: '/api/study-groups/42/picture?v=1&size=1280' }
  await page.route('**/api/study-groups', (route) => route.fulfill({ json: [card(1, '알고리즘 스터디'), card(2, '웹 스터디', { color: 'rose' }), card(42, '사진 스터디', { picture })] }))
  await page.route('**/api/study-groups/42', (route) => route.fulfill({ json: study({ picture }) }))
  await page.route('**/api/study-groups/42/**', (route) => route.fulfill(route.request().url().includes('/picture') ? { body: PIXEL, contentType: 'image/png' } : { json: [] }))
  await page.goto('/study/groups')
  const faces = page.locator('.study-face')
  await expect(faces.nth(0)).toHaveText('알고리즘')
  // Nothing chosen: the colour follows from the id, so neighbours differ.
  await expect(faces.nth(0)).toHaveCSS('background-color', 'rgb(3, 105, 161)')
  await expect(faces.nth(1)).toHaveCSS('background-color', 'rgb(190, 18, 60)')
  await expect(faces.nth(2).locator('img')).toHaveAttribute('src', /size=480$/)
  await expect(page.locator('.study-hero')).toHaveCount(0)
  await fits(page, 'faces')
  await page.getByRole('link', { name: '사진 스터디' }).click()
  const hero = page.locator('.study-hero')
  await expect(hero).toHaveAttribute('src', /size=1280$/)
  expect((await hero.boundingBox()).height).toBeLessThanOrEqual(844 / 3)
})

test('a picture that is gone leaves the colour and the letters, never a broken image', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  const picture = { small: '/api/study-groups/42/picture?v=1&size=480', large: '/api/study-groups/42/picture?v=1&size=1280' }
  await page.route('**/api/study-groups', (route) => route.fulfill({ json: [study({ name: '사진 스터디', picture })] }))
  await page.route('**/api/study-groups/42', (route) => route.fulfill({ json: study({ name: '사진 스터디', picture }) }))
  await page.route('**/api/study-groups/42/**', (route) => route.fulfill(route.request().url().includes('/picture') ? { status: 404, json: {} } : { json: [] }))
  await page.goto('/study/groups')
  await expect(page.locator('.study-face')).toHaveText('사진')
  await expect(page.locator('.study-face img')).toHaveCount(0)
  await page.getByRole('link', { name: '사진 스터디' }).click()
  await expect(page.locator('.study-mark')).toBeVisible()
  await expect(page.locator('.study-hero')).toHaveCount(0)
})

test('관리 saves a colour and a picture at once, and takes the picture down after asking', async ({ page }) => {
  await open(page, study(asLeader))
  const sent = []
  let group = study(asLeader)
  await page.route('**/api/study-groups/42', (route) => route.fulfill({ json: group }))
  await page.route('**/api/study-groups/42/{color,picture,picture?*}', (route) => {
    const request = route.request()
    const method = request.method()
    if (method === 'GET') return route.fulfill({ body: PIXEL, contentType: 'image/png' })
    sent.push(method)
    if (method === 'PUT') group = { ...group, color: request.postDataJSON().color }
    else group = { ...group, picture: method === 'POST' ? { small: '/api/study-groups/42/picture?v=2&size=480', large: '/api/study-groups/42/picture?v=2&size=1280' } : null }
    return route.fulfill({ json: group })
  })
  await page.goto('/study/groups/42')
  await page.getByRole('button', { name: '관리', exact: true }).click()
  const box = page.getByRole('region', { name: '꾸미기' })
  await expect(box.getByRole('group', { name: '색' }).getByRole('button')).toHaveCount(8)
  await expect(box.getByRole('button', { name: '사진 지우기' })).toHaveCount(0)
  await box.getByRole('button', { name: '장미' }).click()
  await expect(box.getByRole('button', { name: '장미' })).toHaveAttribute('aria-pressed', 'true')
  await box.getByLabel('모임 사진 고르기').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: PIXEL })
  await expect(box.locator('.study-face img')).toBeVisible()
  await expect(page.locator('.study-hero')).toBeVisible()
  await box.getByRole('button', { name: '사진 지우기' }).click()
  await page.getByRole('dialog').or(page.getByRole('alertdialog')).getByRole('button', { name: '지우기' }).click()
  await expect(page.locator('.study-hero')).toHaveCount(0)
  expect(sent).toEqual(['PUT', 'POST', 'DELETE'])
  await fits(page, 'dressing')
})
