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

/** A study over a small in-memory server; returns every request it got as [method, path, body]. */
async function open(page, group, { sessions = [], log = [], members = people, materials = [] } = {}) {
  await mockOptionalApis(page)
  await asMember(page)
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
    if (path === 'sessions') return route.fulfill({ json: sessions })
    if (/^sessions\/\d+$/.test(path)) {
      const id = Number(path.split('/')[1])
      if (method === 'PUT') sessions = sessions.map((item) => (item.id === id ? { ...item, ...body, version: 2 } : item))
      return route.fulfill({ json: sessions.find((item) => item.id === id) })
    }
    if (path.endsWith('attendance/close')) { sessions = sessions.map((item) => ({ ...item, attendanceOpen: false })); return route.fulfill({ json: sessions[0] }) }
    if (path.endsWith('roster')) return route.fulfill({ json: { members: [] } })
    if (path === 'notices') return route.fulfill({ json: { pinned: [], notices: [], hasMore: false } })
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
  ] }))
  await page.goto('/study/groups')
  const running = page.getByRole('region', { name: '진행 중' })
  await expect(running).toContainText('김리더 · 공동 61기 박공동')
  await expect(running).toContainText('입문 · 4회차 진행 · 멤버 5명 · 남은 자리 3')
  await expect(running).not.toContainText('출석')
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
  expect(sent.filter(([, path]) => path !== 'log')).toEqual([])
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
  expect(sent.filter(([, path]) => path === 'log')).toEqual([])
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
  await expect(card.getByText('정회원 모두가 볼 수 있어요.')).toBeVisible()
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
  await form.getByLabel('종류').selectOption('STUDY')
  await form.getByRole('button', { name: '제안 등록' }).click()
  await expect.poll(() => posted).toMatchObject({ kind: 'STUDY', level: 'BEGINNER', audience: '처음인 분', preparation: '노트북' })
})
