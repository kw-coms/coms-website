import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { asMember, mockOptionalApis } from './visualSupport.js'

const studentId = '2023000002'
const profileId = 'h3n8vw5r2c'
const kst = (days = 0) => new Date(Date.now() + days * 86400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' })
const membership = (role = 'MEMBER', status = 'APPROVED') => ({ studentId, name: '홍길동', role, status, joinedAt: '2026-12-01T10:00:00' })
const study = (extra = {}) => ({ id: 42, kind: 'STUDY', name: '알고리즘 스터디', description: '매주 한 단원씩 풉니다.', topicTags: ['알고리즘'], term: '2026 2학기', schedule: '매주 화 19:00', place: '동아리방', capacity: 8, status: 'ACTIVE', manager: false, leader: false, leaderName: '홍길동', joinMode: 'APPROVAL', interestSummary: { total: 0, levels: {}, slots: {} }, myMembership: membership(), version: 1, ...extra })
const asLeader = { manager: true, leader: true, myMembership: membership('LEADER') }
const round = (extra = {}) => ({ id: 7, groupId: 42, roundNo: 1, date: kst(3), topic: '그래프', notes: '3장 읽기', attendanceOpen: false, version: 1, ...extra })
const file = (id, title, extra) => ({ id, title, originalName: `${id}.pdf`, studyGroupId: 42, studySessionId: 7, ...extra })

/** A study room over a small in-memory server; returns what the page sent. */
async function room(page, group, { sessions = [round()], materials = [], failUploads = 0, events = [] } = {}) {
  await mockOptionalApis(page)
  await asMember(page)
  const sent = { created: [], updated: [], uploads: [], homework: [], deleted: [], ended: 0 }
  let failures = failUploads
  await page.route('**/api/study-groups/42', (route) => route.fulfill({ json: group }))
  await page.route('**/api/study-groups/42/**', async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname.replace('/api/study-groups/42/', '')
    const method = request.method()
    if (path === 'sessions' && method === 'GET') return route.fulfill({ json: sessions })
    if (path === 'sessions') {
      const body = request.postDataJSON()
      sent.created.push(body)
      sessions = [...sessions, { ...round(), ...body, id: 8, roundNo: 2 }]
      return route.fulfill({ status: 201, json: sessions.at(-1) })
    }
    if (/^sessions\/\d+$/.test(path)) { sent.updated.push(request.postDataJSON()); return route.fulfill({ json: sessions.at(-1) }) }
    if (path === 'sessions/7/homework/me') {
      sent.homework.push([method, method === 'PUT' ? request.postDataJSON() : null])
      sessions = sessions.map((item) => (item.id === 7 ? { ...item, myHomework: method === 'PUT' ? { note: request.postDataJSON().note, doneAt: '2026-12-24T10:00:00', late: true } : null } : item))
      return route.fulfill({ status: 204 })
    }
    if (path === 'sessions/7/homework') return route.fulfill({ json: [{ profileId: 'p1', name: '김부원', note: '풀었어요 https://example.com/solve', doneAt: '2026-12-24T10:00:00', late: false }, { profileId: 'p2', name: '이부원', note: 'javascript:alert(1)', doneAt: null, late: false }] })
    if (path === 'end') { sent.ended += 1; group = { ...group, status: 'ENDED' }; return route.fulfill({ json: group }) }
    if (path.endsWith('roster')) return route.fulfill({ json: { members: [] } })
    if (path === 'events') return route.fulfill({ json: events })
    if (path === 'notices') return route.fulfill({ json: { pinned: [], notices: [], hasMore: false } })
    if (path === 'members') return route.fulfill({ json: [{ ...membership(), studentId: 'p9', name: '박신청', status: 'PENDING' }] })
    return route.fulfill({ json: [] })
  })
  await page.route(/\/api\/files(\?.*)?$/, (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: materials })
    const name = route.request().postData()?.match(/filename="([^"]+)"/)?.[1]
    if (failures > 0) { failures -= 1; return route.fulfill({ status: 400, json: { message: '저장 공간 오류' } }) }
    sent.uploads.push(name)
    return route.fulfill({ status: 201, json: file(90, name) })
  })
  await page.route(/\/api\/files\/\d+$/, (route) => {
    const id = Number(route.request().url().split('/').at(-1))
    sent.deleted.push(id)
    materials = materials.filter((item) => item.id !== id)
    return route.fulfill({ status: 204 })
  })
  return sent
}

test('the list puts my studies first and applies from the card', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  const card = (id, name, extra) => ({ id, name, kind: 'STUDY', topicTags: [], schedule: '매주 화 19:00', leaderName: '홍길동', status: 'RECRUITING', joinMode: 'APPROVAL', capacity: 8, memberCount: 5, ...extra })
  let joins = 0
  let applied = false
  await page.route('**/api/study-groups', (route) => route.fulfill({ json: [
    card(1, '내 알고리즘', { status: 'ACTIVE', myStatus: 'APPROVED', nextRound: { id: 7, date: '2026-12-29', startTime: '19:00', place: '동아리방', topic: '그래프' }, openHomeworkCount: 2 }),
    card(2, '웹 스터디', applied ? { myStatus: 'PENDING' } : {}),
    card(3, '초대 스터디', { joinMode: 'INVITE' }),
    card(4, '가득 스터디', { memberCount: 8 }),
    card(5, '지난 스터디', { status: 'ENDED' }),
  ] }))
  await page.route('**/api/study-groups/2/join', (route) => { joins += 1; applied = true; return route.fulfill({ json: membership('MEMBER', 'PENDING') }) })
  await page.goto('/study/groups')
  await expect(page.locator('.study-list-head > h2')).toHaveText(['내 스터디', '모집 중', '끝난 스터디'])
  const mine = page.getByRole('region', { name: '내 스터디' })
  await expect(mine).toContainText('12월 29일 (화) 19:00 · 동아리방')
  await expect(mine).toContainText('안 한 과제 2개')
  const recruiting = page.getByRole('region', { name: '모집 중' })
  await expect(recruiting).toContainText('남은 자리 3')
  await expect(recruiting).toContainText('초대로만 참여')
  await expect(recruiting).toContainText('자리 마감')
  await expect(recruiting.getByRole('button')).toHaveCount(1)
  await expect(page.getByRole('region', { name: '끝난 스터디' })).toContainText('지난 스터디')
  await recruiting.getByRole('button', { name: '웹 스터디 신청' }).click()
  await expect(mine).toContainText('승인 대기')
  expect(joins).toBe(1)
})

test('a visitor sees the list without an apply button, a pending applicant sees the intro without tabs', async ({ page }) => {
  await mockOptionalApis(page)
  await page.route('**/api/study-groups', (route) => route.fulfill({ json: [{ id: 2, name: '웹 스터디', topicTags: [], status: 'RECRUITING', capacity: 8, memberCount: 1 }] }))
  await page.goto('/study/groups')
  await expect(page.getByRole('link', { name: '웹 스터디' })).toBeVisible()
  await expect(page.getByRole('button', { name: /신청|바로 참여/ })).toHaveCount(0)

  await room(page, study({ myMembership: membership('MEMBER', 'PENDING') }))
  await page.goto('/study/groups/42?round=7')
  await expect(page.getByText('참여 승인을 기다리는 중입니다.')).toBeVisible()
  await expect(page.getByRole('heading', { name: /수요조사/ })).toBeVisible()
  await expect(page.getByRole('tab')).toHaveCount(0)
})

test('the leader posts a round with a link, a file and homework; a failed file is retried without a second round', async ({ page }) => {
  const sent = await room(page, study(asLeader), { sessions: [], failUploads: 1 })
  await page.goto('/study/groups/42')
  await expect(page.getByRole('button', { name: '가입 요청 1건' })).toBeVisible()
  await page.getByRole('region', { name: '다음 모임' }).getByRole('button', { name: '회차 올리기' }).click()
  const form = page.getByRole('form', { name: '회차 올리기' })
  await expect(form.getByLabel('과제')).toHaveCount(0)
  await form.getByLabel('시각').fill('19:00')
  await form.getByLabel('주제').fill('이분 탐색')
  await form.getByRole('button', { name: '+ 링크' }).click()
  await form.getByLabel('링크 1 주소').fill('https://example.com/slide')
  await form.getByRole('button', { name: '+ 파일' }).click()
  await form.getByLabel('파일').setInputFiles({ name: 'week2.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') })
  await form.getByRole('button', { name: '+ 과제' }).click()
  await form.getByLabel('과제').fill('1920 풀기')
  await form.getByLabel('마감일').fill('2026-12-30')
  await form.getByRole('button', { name: '올리기', exact: true }).click()
  await expect(form.getByRole('alert')).toContainText('week2.pdf (저장 공간 오류)')
  await expect(page.getByRole('article', { name: '2회 · 이분 탐색' })).toBeVisible()
  await expect(form.getByLabel('주제')).toHaveValue('이분 탐색')
  await form.getByRole('button', { name: '파일 다시 올리기' }).click()
  await expect(form).toHaveCount(0)
  await expect(page.getByText('회차를 올렸어요.')).toBeVisible()
  expect(sent.created).toHaveLength(1)
  expect(sent.updated).toHaveLength(0)
  expect(sent.uploads).toEqual(['week2.pdf'])
  expect(sent.created[0]).toMatchObject({ startTime: '19:00', place: '동아리방', topic: '이분 탐색', homework: '1920 풀기', homeworkDueAt: '2026-12-30T23:59:00', links: [{ label: 'example.com', url: 'https://example.com/slide' }] })
  await expect(page.getByRole('link', { name: 'example.com' })).toHaveAttribute('rel', 'noopener noreferrer')
})

test('a member finishes homework with a note and undoes it from the round a notification opens', async ({ page }) => {
  const sent = await room(page, study(), { sessions: [round({ homework: '1920 풀기', homeworkDueAt: `${kst(1)}T23:59:00`, homeworkDoneCount: 1, homeworkTotal: 3 })] })
  await page.goto('/study/groups/42?round=7')
  await expect(page.getByRole('tab', { name: '회차' })).toHaveAttribute('aria-selected', 'true')
  const card = page.getByRole('article', { name: '1회 · 그래프' })
  await expect(card).toBeFocused()
  await expect(card).toBeInViewport()
  await expect(card.getByRole('button', { name: '제출 현황' })).toHaveCount(0)
  await card.getByRole('button', { name: '메모 남기기' }).click()
  await card.getByLabel('링크나 메모').fill('https://example.com/me')
  await card.getByRole('button', { name: '완료', exact: true }).click()
  await expect(card.getByRole('status')).toHaveText('✓ 완료 · 늦음')
  await expect(card.getByRole('link', { name: 'https://example.com/me' })).toBeVisible()
  await card.getByRole('button', { name: '완료 취소' }).click()
  await expect(card.getByRole('button', { name: '완료', exact: true })).toBeVisible()
  expect(sent.homework).toEqual([['PUT', { note: 'https://example.com/me' }], ['DELETE', null]])
  // The note that was taken back does not go out again with the next 완료, nor one whose field was closed.
  await card.getByRole('button', { name: '메모 남기기' }).click()
  await card.getByLabel('링크나 메모').fill('쓰다 만 메모')
  await card.getByRole('button', { name: '쓰기 취소' }).click()
  await card.getByRole('button', { name: '완료', exact: true }).click()
  await expect(card.getByRole('status')).toBeVisible()
  expect(sent.homework.at(-1)).toEqual(['PUT', {}])
  await card.getByRole('button', { name: '완료 취소' }).click()
  await expect(card.getByRole('button', { name: '완료', exact: true })).toBeVisible()
  // 홈 lists the open homework and leads back to its round.
  await page.getByRole('tab', { name: '홈' }).click()
  await page.getByRole('region', { name: '내 할 일' }).getByRole('button', { name: /1920 풀기/ }).click()
  await expect(card).toBeFocused()
})

test('the leader sees who is done, and only https addresses become links', async ({ page }) => {
  await room(page, study(asLeader), { sessions: [round({ homework: '과제', homeworkDoneCount: 1, homeworkTotal: 2 })] })
  await page.goto('/study/groups/42?round=7')
  await page.getByRole('button', { name: '제출 현황' }).click()
  const list = page.getByRole('list', { name: '제출 현황' })
  await expect(list.getByRole('listitem')).toHaveCount(2)
  await expect(list).toContainText('아직')
  await expect(list.getByRole('link', { name: 'https://example.com/solve' })).toBeVisible()
  await expect(list.locator('a[href^="javascript"]')).toHaveCount(0)
})

test('a round is deleted only after the confirmation inside the page', async ({ page }) => {
  const sent = await room(page, study(asLeader))
  let deleted = false
  await page.route('**/api/study-groups/42/sessions/7', (route) => { deleted = route.request().method() === 'DELETE'; return route.fulfill({ status: 409, json: { message: '출석을 시작한 회차는 지울 수 없습니다.' } }) })
  await page.goto('/study/groups/42?round=7')
  await page.getByRole('button', { name: '회차 삭제' }).click()
  expect(deleted).toBe(false)
  await page.getByRole('group', { name: '회차 삭제 확인' }).getByRole('button', { name: '삭제하기' }).click()
  await expect(page.getByRole('alert')).toContainText('출석을 시작한 회차는 지울 수 없습니다.')
  expect(sent.created).toEqual([])
})

const shared = [file(1, '발표 자료', { byLeader: true, uploaderProfileId: 'lead', uploaderName: '리더' }), file(2, '내 정리', { byLeader: false, uploaderProfileId: profileId, uploaderName: '홍길동' }), file(3, '남의 정리', { byLeader: false, uploaderProfileId: 'other', uploaderName: '김부원' })]

test('files are split by uploader; a member deletes only their own, after asking', async ({ page }) => {
  const sent = await room(page, study(), { materials: shared })
  await page.goto('/study/groups/42?round=7')
  const card = page.getByRole('article', { name: '1회 · 그래프' })
  await expect(card.getByRole('heading', { name: '스터디장 자료' })).toBeVisible()
  await expect(card.getByRole('heading', { name: '멤버 공유' })).toBeVisible()
  await expect(card).toContainText('김부원')
  await expect(card.getByRole('button', { name: / 삭제$/ })).toHaveCount(1)
  await card.getByRole('button', { name: '내 정리 삭제' }).click()
  expect(sent.deleted).toEqual([])
  await card.getByRole('button', { name: '삭제하기' }).click()
  await expect(card.getByText('내 정리')).toHaveCount(0)
  expect(sent.deleted).toEqual([2])
})

test('the leader may delete any file and ends the study after one confirmation; then nothing can be uploaded', async ({ page }) => {
  const sent = await room(page, study(asLeader), { materials: shared })
  await page.goto('/study/groups/42?round=7')
  await expect(page.getByRole('button', { name: /(자료|정리) 삭제$/ })).toHaveCount(3)
  await expect(page.getByRole('button', { name: '파일 올리기' })).toHaveCount(2)
  await page.getByRole('button', { name: '관리', exact: true }).click()
  await page.getByRole('button', { name: '스터디 종료' }).click()
  const confirm = page.getByRole('group', { name: '스터디 종료 확인' })
  await expect(confirm).toContainText('기록은 남고, 여기에서 다시 열 수 없어요.')
  expect(sent.ended).toBe(0)
  await confirm.getByRole('button', { name: '끝내기' }).click()
  await expect(page.getByText('현재 종료')).toBeVisible()
  await expect(page.getByRole('button', { name: '파일 올리기' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '회차 올리기' })).toHaveCount(0)
  expect(sent.ended).toBe(1)
})

test('a removed member is told to ask the leader instead of getting an apply button', async ({ page }) => {
  await room(page, study({ myMembership: membership('MEMBER', 'REMOVED') }))
  await page.route('**/api/study-groups', (route) => route.fulfill({ json: [{ id: 42, name: '웹 스터디', topicTags: [], status: 'RECRUITING', capacity: 8, memberCount: 1, removed: true }] }))
  for (const [path, told] of [['/study/groups', '리더가 내보내서 신청할 수 없어요. 리더에게 문의해 주세요.'], ['/study/groups/42', '리더가 멤버에서 제거했습니다. 리더가 복원해야 다시 참여할 수 있습니다.']]) {
    await page.goto(path)
    await expect(page.getByText(told)).toBeVisible()
    await expect(page.getByRole('button', { name: /신청|바로 참여/ })).toHaveCount(0)
  }
})

test('join requests that cannot be loaded say so and can be retried', async ({ page }) => {
  await room(page, study(asLeader))
  let fail = true
  await page.route('**/api/study-groups/42/members', (route) => fail
    ? route.fulfill({ status: 500, json: { message: '서버 오류' } })
    : route.fulfill({ json: [{ ...membership(), studentId: 'p9', name: '박신청', status: 'PENDING' }] }))
  await page.goto('/study/groups/42')
  const failed = page.getByRole('region', { name: '가입 요청' })
  await expect(failed).toContainText('가입 요청을 불러오지 못했어요.')
  fail = false
  await failed.getByRole('button', { name: '다시 시도' }).click()
  await expect(page.getByRole('button', { name: /가입 요청 1건/ })).toBeVisible()
  await expect(failed).toHaveCount(0)
})

test('홈 shows the nearest meeting of the rounds and the confirmed meetings', async ({ page }) => {
  await room(page, study(), {
    sessions: [round({ date: kst(-1), topic: '지난 회차' }), round({ id: 8, roundNo: 2, date: kst(5), topic: '다음 회차' })],
    events: [{ id: 1, title: '번개 모임', startsAt: `${kst(2)}T19:00:00`, place: '카페', pollId: 1 }],
  })
  await page.goto('/study/groups/42')
  const next = page.getByRole('region', { name: '다음 모임' })
  await expect(next).toContainText('번개 모임')
  await expect(next).toContainText('카페')
  await expect(next).not.toContainText('회차')
})

test('the four tabs work with the keyboard, the old screens are reachable, and 390px has no sideways scroll', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await room(page, study(asLeader), { sessions: [round({ homework: '아주긴과제'.repeat(30), links: [{ label: '아주긴링크'.repeat(12), url: 'https://example.com' }] })], materials: shared })
  await page.goto('/study/groups/42')
  await expect(page.getByRole('tab')).toHaveText(['홈', '회차', '대화', '멤버'])
  const fits = async (label) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), label).toBeLessThanOrEqual(0)
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
    expect(results.violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => v.id), label).toEqual([])
  }
  await fits('home')
  for (const [name, heading] of [['공지 전체', '공지 쓰기'], ['날짜 투표', '날짜 투표'], ['사진첩', '모임 사진첩'], ['모임 정보', '모임 소개']]) {
    await page.getByRole('navigation', { name: '더 보기' }).getByRole('button', { name }).click()
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible()
    await page.getByRole('button', { name: '← 홈' }).click()
    await expect(page.getByRole('button', { name })).toBeFocused()
  }
  await page.getByRole('tab', { name: '홈' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('tab', { name: '회차' })).toBeFocused()
  await expect(page.getByRole('article')).toBeVisible()
  await fits('rounds')
  await page.getByRole('button', { name: '회차 올리기' }).click()
  for (const name of ['+ 링크', '+ 파일', '+ 과제']) await page.getByRole('button', { name }).click()
  await fits('form')
  await page.getByRole('tab', { name: '회차' }).focus()
  await page.keyboard.press('End')
  await expect(page.getByRole('tab', { name: '멤버' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('heading', { name: '과목별 학습 진도' })).toBeVisible()
  await fits('members')
  await page.getByRole('button', { name: '관리', exact: true }).click()
  await expect(page.getByRole('button', { name: '스터디 정보 수정' })).toBeVisible()
  await fits('manage')
})

test('the 소모임 room keeps its tabs', async ({ page }) => {
  await room(page, study({ kind: 'CLUB', ...asLeader }))
  await page.goto('/groups/42')
  await expect(page.getByRole('tab')).toHaveText(['소개', '공지', '대화', '일정', '회차/출석', '사진첩', '멤버', '관리'])
})

test('a notice notification opens the notice list on 홈', async ({ page }) => {
  await room(page, study())
  await page.route('**/api/study-groups/42/notices', (route) => route.fulfill({ json: { pinned: [], notices: [{ id: 5, title: '휴강 안내', body: '다음 주는 쉽니다', pinned: false, authorName: '홍길동', createdAt: '2026-12-20T10:00:00', updatedAt: '2026-12-20T10:00:00' }], hasMore: false } }))
  await page.goto('/study/groups/42?notice=5')
  await expect(page.getByRole('tab', { name: '홈' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('#group-notice-5')).toHaveAttribute('aria-current', 'true')
  await page.getByRole('button', { name: '← 홈' }).click()
  await expect(page.getByRole('region', { name: '다음 모임' })).toBeVisible()
})

test('the bell opens the round of its notification, also one posted after the list was read', async ({ page }) => {
  const sessions = [round()]
  await room(page, study(), { sessions })
  await page.route('**/api/notifications', (route) => route.fulfill({ json: [{ id: 41, type: 'STUDY_ACTIVITY', message: '알고리즘 스터디 2회가 올라왔습니다', acceptUrl: '/study/groups/42?round=9', read: false, createdAt: '2026-12-24T10:00:00' }] }))
  await page.route('**/api/notifications/summary', (route) => route.fulfill({ json: { unreadCount: 1 } }))
  await page.route('**/api/notifications/41/read', (route) => route.fulfill({ json: {} }))
  await page.goto('/study/groups/42')
  await expect(page.getByText('1회 · 그래프')).toBeVisible()
  sessions.push(round({ id: 9, roundNo: 2, topic: '최단 경로' }))
  await page.getByRole('button', { name: /알림/ }).first().click()
  await page.getByText('알고리즘 스터디 2회가 올라왔습니다').click()
  await expect(page).toHaveURL(/\/study\/groups\/42\?round=9$/)
  await expect(page.getByRole('article', { name: '2회 · 최단 경로' })).toBeFocused()
  await expect(page.getByText('삭제된 회차예요.')).toHaveCount(0)
})

test('leaving the tab after a failed file drops the form, so the saved round is not posted twice', async ({ page }) => {
  const sent = await room(page, study(asLeader), { sessions: [], failUploads: 1 })
  await page.goto('/study/groups/42')
  await page.getByRole('region', { name: '다음 모임' }).getByRole('button', { name: '회차 올리기' }).click()
  const form = page.getByRole('form', { name: '회차 올리기' })
  await form.getByLabel('주제').fill('최단 경로')
  await form.getByRole('button', { name: '+ 파일' }).click()
  await form.getByLabel('파일').setInputFiles({ name: 'a.pdf', mimeType: 'application/pdf', buffer: Buffer.from('a') })
  await form.getByRole('button', { name: '올리기', exact: true }).click()
  await expect(form.getByRole('button', { name: '파일 다시 올리기' })).toBeVisible()
  await page.getByRole('tab', { name: '회차' }).click()
  await expect(form.getByLabel('주제'), 'the open tab clicked again keeps what was typed').toHaveValue('최단 경로')
  await page.getByRole('tab', { name: '멤버' }).click()
  // The file is not up yet, so it asks first.
  await page.locator('.coms-confirm-card').getByRole('button', { name: '떠나기', exact: true }).click()
  await page.getByRole('tab', { name: '회차' }).click()
  await expect(form).toHaveCount(0)
  await expect(page.getByRole('article', { name: '2회 · 최단 경로' })).toBeVisible()
  expect(sent.created).toHaveLength(1)
})
