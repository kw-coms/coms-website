import { expect, test } from '@playwright/test'
import { asMember, expectMembersGate, mockAdminApis, mockOptionalApis, signInHint } from './visualSupport.js'

const day = (offset) => {
  const date = new Date(Date.now() + offset * 86400000)
  return `${date.toISOString().slice(0, 10)}T00:00:00`
}

async function signedInMember(page) {
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/api/notifications**', (route) => route.fulfill({ status: 200, json: [] }))
}

const baseEvent = { description: '', totalVotes: 0, myEntryId: null, entryCount: 0, entries: [], goingCount: 0, maybeCount: 0, notGoingCount: 0, myRsvpStatus: null, createdByName: '관리자', createdAt: day(-3), updatedAt: day(-3) }
const events = [
  { ...baseEvent, id: 1, title: '지난 회지 투표', startsAt: day(-30), endsAt: day(-20), votingOpen: false, entryCount: 2, totalVotes: 4 },
  { ...baseEvent, id: 7, title: '봄 MT', description: '<p>가평 1박 2일</p>', startsAt: day(10), endsAt: day(11), votingOpen: false },
  { ...baseEvent, id: 2, title: '진행 중 인기투표', startsAt: day(-2), endsAt: day(5), votingOpen: true, entryCount: 1, totalVotes: 3 },
]

async function mockEvents(page) {
  await page.route('**/api/club-events', (route) => route.fulfill({ status: 200, json: events }))
  await page.route(/\/api\/club-events\/\d+$/, (route) => {
    const id = Number(route.request().url().split('/').pop())
    const found = events.find((item) => item.id === id)
    return found ? route.fulfill({ status: 200, json: found }) : route.fulfill({ status: 404, json: { message: 'not found' } })
  })
}

test.describe('club events', () => {
  test('an opened event has its own address that survives reload and Back', async ({ page }) => {
    await signedInMember(page)
    await mockEvents(page)
    await page.goto('/activity-events')
    await page.locator('.club-event-list-button').filter({ hasText: '봄 MT' }).click()
    await expect(page).toHaveURL(/\/activity-events\/7$/)
    await expect(page.getByRole('heading', { name: '봄 MT', level: 2 })).toBeVisible()
    await page.reload()
    await expect(page).toHaveURL(/\/activity-events\/7$/)
    await expect(page.getByRole('heading', { name: '봄 MT', level: 2 })).toBeVisible()
    await page.goBack()
    await expect(page).toHaveURL(/\/activity-events$/)
    await expect(page.locator('.club-event-list-button').first()).toBeVisible()
    await page.goto('/activity-events/7')
    await page.getByRole('button', { name: '목록' }).click()
    await expect(page).toHaveURL(/\/activity-events$/)
  })

  test('an unknown event id says so and links back', async ({ page }) => {
    await signedInMember(page)
    await mockEvents(page)
    await page.goto('/activity-events/999')
    await expect(page.getByRole('heading', { name: '이벤트를 찾을 수 없습니다.' })).toBeVisible()
    await page.getByRole('button', { name: '이벤트 목록으로' }).click()
    await expect(page).toHaveURL(/\/activity-events$/)
  })

  test('the detail copies its link', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await signedInMember(page)
    await mockEvents(page)
    await page.goto('/activity-events/7')
    await page.getByRole('button', { name: '링크 복사' }).click()
    await expect(page.getByText('링크를 복사했습니다.')).toBeVisible()
    expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/\/activity-events\/7$/)
  })

  test('a plain event shows no contest wording; a contest still does', async ({ page }) => {
    await signedInMember(page)
    await mockEvents(page)
    await page.goto('/activity-events/7')
    await expect(page.getByRole('heading', { name: '봄 MT', level: 2 })).toBeVisible()
    await expect(page.getByText('가평 1박 2일')).toBeVisible()
    const main = page.locator('#activity-events')
    for (const text of ['EVENT CONTEST', 'Event contest', '투표 종료', '0표', '작품']) {
      await expect(main.getByText(text, { exact: false })).toHaveCount(0)
    }
    await page.goto('/activity-events/2')
    await expect(page.getByText('투표 진행 중')).toBeVisible()
    await expect(page.getByText('3표')).toBeVisible()
  })

  test('the list shows open events first, then upcoming, then closed, and no vote counts on a plain event', async ({ page }) => {
    await signedInMember(page)
    await mockEvents(page)
    await page.goto('/activity-events')
    await expect(page.locator('.club-event-list-card strong').first()).toBeVisible()
    expect(await page.locator('.club-event-list-card .club-event-list-button strong').allTextContents()).toEqual(['진행 중 인기투표', '봄 MT', '지난 회지 투표'])
    const plain = page.locator('.club-event-list-card').filter({ hasText: '봄 MT' })
    await expect(plain.getByText('표', { exact: false })).toHaveCount(0)
  })

  test('the entry form tells the truth: only admins upload works', async ({ page }) => {
    await signedInMember(page)
    await mockEvents(page)
    await page.goto('/activity-events/2')
    await expect(page.getByRole('heading', { name: '진행 중 인기투표', level: 2 })).toBeVisible()
    await expect(page.getByRole('form', { name: '이벤트 회지 글쓰기' })).toHaveCount(0)
    await expect(page.getByText('업로드할 수 있습니다')).toHaveCount(0)
    await expect(page.getByText('운영진이 작품을 등록하면 랭킹이 이곳에 표시됩니다.')).toBeVisible()
  })
})

const notice = (id, title, createdAt, extra = {}) => ({ id, title, content: `<p>${title} 본문</p>`, category: 'GENERAL', author: '운영진', authorStudentId: 'staff', pinned: false, createdAt, viewCount: 0, upvotes: 0, myVote: 0, ...extra })
const noticeRows = [
  notice(1, '오래된 고정 공지', '2026-01-01T09:00:00', { pinned: true }),
  notice(2, '이번 주 최신 공지', '2026-06-01T09:00:00'),
  notice(3, '지난달 공지', '2026-05-01T09:00:00', { content: '<p>비밀문장찾기 포함</p>' }),
]

async function noticesAsMember(page, { role = 'USER', studentId = '2023000002', permissions = [] } = {}) {
  await signedInMember(page)
  await signInHint(page)
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: { id: 5, studentId, name: '홍길동', role, emailVerified: true } }))
  await page.route('**/api/permissions/me', (route) => route.fulfill({ json: { role, permissions } }))
  await page.route('**/api/notices', (route) => route.fulfill({ json: noticeRows }))
  await page.route(/\/api\/notices\/\d+$/, (route) => {
    const id = Number(route.request().url().split('/').pop())
    return route.fulfill({ json: noticeRows.find((row) => row.id === id) })
  })
}

test.describe('notices', () => {
  test('study notices can be filtered and authored under the same category', async ({ page }) => {
    await mockAdminApis(page)
    const rows = [notice(31, '전체 모임 안내', '2026-12-03T10:00:00'), notice(32, 'C 스터디 안내', '2026-12-04T10:00:00', { category: 'STUDY' })]
    let submitted
    await page.route('**/api/notices', route => {
      if (route.request().method() === 'POST') {
        submitted = route.request().postDataJSON()
        return route.fulfill({ json: notice(33, submitted.title, '2026-12-05T10:00:00', { category: submitted.category }) })
      }
      return route.fulfill({ json: rows })
    })
    await page.goto('/notices')
    await page.getByRole('button', { name: '스터디', exact: true }).click()
    await expect(page.locator('tbody tr[role="button"]')).toHaveCount(1)
    await expect(page.locator('tbody tr[role="button"]')).toContainText('C 스터디 안내')
    await page.getByRole('button', { name: '공지 작성' }).click()
    await page.getByPlaceholder('제목', { exact: true }).fill('Python 스터디 안내')
    await page.locator('[contenteditable="true"]').last().fill('다음 주 학습 계획')
    await page.getByRole('button', { name: '저장', exact: true }).click()
    await expect.poll(() => submitted?.category).toBe('STUDY')
    await expect(page.getByRole('status').filter({ hasText: '공지를 게시했습니다.' }).getByRole('button', { name: /공유 앱 선택|카톡용 문구 복사/ })).toBeVisible()
  })

  test('a visitor can copy an explicitly public notice for Kakao', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await mockOptionalApis(page)
    const publicNotice = notice(4, '공개 세미나 안내', '2026-12-05T10:00:00', { publicVisible: true })
    await page.route('**/api/notices/4', route => route.fulfill({ json: publicNotice }))
    await page.goto('/notices/4')

    await page.getByRole('button', { name: '카톡용 문구 복사' }).click()
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`COM's 공지\n공개 세미나 안내\n\n${new URL(page.url()).origin}/notices/4`)
    await expect(page).toHaveURL(/\/notices\/4$/)
  })

  test('Kakao copy keeps a public title and hides a member-only title', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await noticesAsMember(page)
    await page.route('**/api/notices/1', route => route.fulfill({ json: { ...noticeRows[0], publicVisible: true } }))
    await page.goto('/notices/1')
    await page.getByRole('button', { name: '카톡용 문구 복사' }).click()
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`COM's 공지\n오래된 고정 공지\n\n${new URL(page.url()).origin}/notices/1`)

    await page.goto('/notices/2')
    await page.getByRole('button', { name: '카톡용 문구 복사' }).click()
    const copied = await page.evaluate(() => navigator.clipboard.readText())
    expect(copied).toBe(`COM's 회원 공지\n로그인한 동아리원만 볼 수 있습니다.\n\n${new URL(page.url()).origin}/notices/2`)
    expect(copied).not.toContain(noticeRows[1].title)
  })

  test('the device share picker gets the notice link and redacts member-only titles', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'share', { configurable: true, value: async (payload) => { window.__noticeShare = payload } })
    })
    await noticesAsMember(page)
    await page.goto('/notices/2')
    await expect.poll(() => page.evaluate(() => window.__noticeShare)).toBeUndefined()
    await page.getByRole('button', { name: '공유 앱 선택', exact: true }).click()
    const payload = await page.evaluate(() => window.__noticeShare)
    expect(payload).toEqual({ title: "COM's 회원 공지", text: "COM's 회원 공지\n로그인한 동아리원만 볼 수 있습니다.", url: `${new URL(page.url()).origin}/notices/2` })
    expect(JSON.stringify(payload)).not.toContain(noticeRows[1].title)
  })

  test('an officer keeps the notice write button when the permissions API is unavailable', async ({ page }) => {
    await noticesAsMember(page, { role: 'OFFICER' })
    let unavailable = true
    await page.route('**/api/permissions/me', (route) => unavailable
      ? route.fulfill({ status: 503, json: { message: 'Unavailable' } })
      : route.fulfill({ json: { role: 'OFFICER', permissions: ['operations.panel'] } }))
    await page.goto('/notices')
    await expect(page.getByRole('button', { name: '공지 작성' })).toBeVisible()

    unavailable = false
    await page.reload()
    await expect(page.getByRole('button', { name: '임원', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: '공지 작성' })).toHaveCount(0)
  })

  test('"최신" card shows the newest notice, not the first pinned one, and says 고정', async ({ page }) => {
    await noticesAsMember(page)
    await page.goto('/notices')
    const card = page.locator('button:visible').filter({ hasText: '최신 공지' }).first()
    await expect(card).toContainText('이번 주 최신 공지')
    await expect(card).not.toContainText('오래된 고정 공지')
    await expect(page.locator('tbody tr').filter({ hasText: '오래된 고정 공지' }).getByText('고정', { exact: true })).toBeVisible()
  })

  test('the search box says it searches the body and does', async ({ page }) => {
    await noticesAsMember(page)
    await page.goto('/notices')
    const search = page.getByPlaceholder('제목, 내용, 작성자 검색')
    await search.fill('비밀문장찾기')
    await expect(page.locator('tbody tr')).toHaveCount(1)
    await expect(page.locator('tbody tr')).toContainText('지난달 공지')
  })

  test('new notices show a dot per browser, opening one clears it, 모두 읽음 clears the rest', async ({ page }) => {
    await noticesAsMember(page)
    await page.addInitScript(() => {
      if (!localStorage.getItem('kwcoms-notice-read:v1:2023000002')) {
        const seenAt = new Date('2026-05-15T00:00:00').getTime()
        localStorage.setItem('kwcoms-notice-read:v1:2023000002', JSON.stringify({ seenAt, lastVisit: Date.now(), readIds: [] }))
      }
    })
    await page.goto('/notices')
    const dots = page.locator('[data-notice-new]:visible')
    await expect(dots).toHaveCount(1)
    await expect(page.locator('tbody tr').filter({ hasText: '이번 주 최신 공지' }).locator('[data-notice-new]')).toBeVisible()
    await page.locator('tbody tr').filter({ hasText: '이번 주 최신 공지' }).click()
    await expect(page).toHaveURL(/\/notices\/2$/)
    await page.goBack()
    await expect(page.locator('tbody tr').filter({ hasText: '이번 주 최신 공지' })).toBeVisible()
    await expect(dots).toHaveCount(0)
    await expect(page.getByRole('button', { name: '모두 읽음' })).toHaveCount(0)
  })

  test('모두 읽음 marks everything read', async ({ page }) => {
    await noticesAsMember(page)
    await page.addInitScript(() => {
      if (!localStorage.getItem('kwcoms-notice-read:v1:2023000002')) localStorage.setItem('kwcoms-notice-read:v1:2023000002', JSON.stringify({ seenAt: new Date('2026-04-01T00:00:00').getTime(), lastVisit: Date.now(), readIds: [] }))
    })
    await page.goto('/notices')
    await expect(page.locator('[data-notice-new]:visible')).toHaveCount(2)
    await page.getByRole('button', { name: '모두 읽음' }).click()
    await expect(page.locator('[data-notice-new]:visible')).toHaveCount(0)
    await page.reload()
    await expect(page.locator('tbody tr').first()).toBeVisible()
    await expect(page.locator('[data-notice-new]:visible')).toHaveCount(0)
  })

  test('on phones the featured notices are one compact row', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await noticesAsMember(page)
    await page.goto('/notices')
    const row = page.locator('[data-notice-featured-compact]')
    await expect(row).toBeVisible()
    expect((await row.boundingBox()).height).toBeLessThan(90)
    await expect(page.locator('button:visible').filter({ hasText: '이번 주 최신 공지' }).first()).toBeVisible()
  })

  test('a compact featured notice shows the unread marker on phones', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await noticesAsMember(page)
    await page.addInitScript(() => {
      localStorage.setItem('kwcoms-notice-read:v1:2023000002', JSON.stringify({
        seenAt: new Date('2026-05-15T00:00:00').getTime(), lastVisit: Date.now(), readIds: [],
      }))
    })
    await page.goto('/notices')
    const latest = page.locator('[data-notice-featured-compact] button').filter({ hasText: '이번 주 최신 공지' })
    await expect(latest.locator('[data-notice-new]')).toContainText('새 글')
  })

  // Editing and deleting a notice both follow notice.write now; being its author grants neither.
  test('an author without notice.write sees neither 수정 nor 삭제', async ({ page }) => {
    await noticesAsMember(page, { studentId: 'staff' })
    await page.goto('/notices/2')
    await expect(page.getByRole('heading', { name: '이번 주 최신 공지' })).toBeVisible()
    await expect(page.getByRole('button', { name: '수정', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: '삭제', exact: true })).toHaveCount(0)
  })

  test('an officer with notice.write can edit and delete another author\'s notice', async ({ page }) => {
    await noticesAsMember(page, { role: 'OFFICER', studentId: 'someone-else', permissions: ['notice.write'] })
    let updated = null
    let deleted = false
    await page.route('**/api/notices/2', (route) => {
      if (route.request().method() === 'DELETE') { deleted = true; return route.fulfill({ status: 204 }) }
      if (route.request().method() === 'PUT') updated = route.request().postDataJSON()
      return route.fulfill({ json: { ...noticeRows[1], ...updated } })
    })
    await page.goto('/notices/2')
    await expect(page.getByRole('button', { name: '삭제', exact: true })).toBeVisible()
    await page.getByRole('button', { name: '수정', exact: true }).click()
    await expect(page.locator('[contenteditable="true"]').last()).toContainText('이번 주 최신 공지 본문')
    await page.getByPlaceholder('제목', { exact: true }).fill('임원이 고친 공지')
    await page.getByRole('button', { name: '저장', exact: true }).click()
    await expect.poll(() => updated?.title).toBe('임원이 고친 공지')
    await expect(page.getByRole('heading', { name: '임원이 고친 공지' })).toBeVisible()
    await page.getByRole('button', { name: '삭제', exact: true }).click()
    await page.getByRole('dialog', { name: '공지사항을 삭제하시겠습니까?' }).getByRole('button', { name: '확인', exact: true }).click()
    await expect.poll(() => deleted).toBe(true)
    await expect(page).toHaveURL(/\/notices$/)
  })
})

const inlineDraftNotice = (page) => page.locator('div[role="status"]').filter({ has: page.getByRole('button', { name: '임시 저장본 삭제' }) })
const draftKeys = (page) => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('kwcoms-draft:v1:')))
const memberKeys = (page, member) => page.evaluate((owner) => Object.keys(localStorage).filter((key) => key.startsWith(`kwcoms-draft:v1:${owner}:`) || key === `kwcoms-notice-read:v1:${owner}`), member)

test.describe('editor drafts', () => {
  let submitted = null
  async function adminCommunity(page) {
    await mockAdminApis(page)
    await page.route('**/api/community/posts{,?*}', (route) => route.request().method() === 'GET'
      ? route.fulfill({ json: [] })
      : route.fulfill({ json: { id: 91, ...(submitted = route.request().postDataJSON()), authorName: '관리자', authorStudentId: '2020123456', createdAt: '2026-06-22T01:00:00', viewCount: 0, upvotes: 0, downvotes: 0, myVote: 0, commentCount: 0 } }))
  }

  async function dirtyPostEditor(page) {
    await adminCommunity(page)
    await page.goto('/community')
    await page.getByRole('button', { name: '글쓰기' }).click()
    await page.locator('.community-compose-title').fill('떠나기 전에 쓴 글')
    await expect.poll(() => draftKeys(page)).toHaveLength(1)
  }

  test('a post draft is saved, restored with a notice, deletable and cleared on submit', async ({ page }) => {
    await adminCommunity(page)
    await page.goto('/community')
    await page.getByRole('button', { name: '글쓰기' }).click()
    await page.locator('.community-compose-title').fill('쓰다 만 글')
    await page.locator('.community-compose-editor [contenteditable="true"]').fill('본문 초안')
    await expect.poll(() => draftKeys(page)).toHaveLength(1)

    await page.reload()
    await page.getByRole('button', { name: '글쓰기' }).click()
    await expect(inlineDraftNotice(page)).toBeVisible()
    await expect(page.locator('.community-compose-title')).toHaveValue('쓰다 만 글')
    await expect(page.locator('.community-compose-editor [contenteditable="true"]')).toContainText('본문 초안')
    const banner = await inlineDraftNotice(page).boundingBox()
    const titleBox = await page.locator('.community-compose-title').boundingBox()
    expect(banner.y + banner.height).toBeLessThanOrEqual(titleBox.y)

    await page.getByRole('button', { name: '임시 저장본 삭제' }).click()
    await expect(inlineDraftNotice(page)).toHaveCount(0)
    await expect(page.locator('.community-compose-title')).toHaveValue('')
    await expect.poll(() => draftKeys(page)).toHaveLength(0)

    await page.locator('.community-compose-title').fill('올릴 글')
    await page.locator('.community-compose-editor [contenteditable="true"]').fill('올릴 본문')
    await expect.poll(() => draftKeys(page)).toHaveLength(1)
    await page.getByRole('button', { name: '글 등록' }).click()
    await expect.poll(() => submitted).toMatchObject({ title: '올릴 글' })
    await page.waitForTimeout(2200)
    expect(await draftKeys(page)).toHaveLength(0)
  })

  test('leaving through the header (button navigate) asks first, even right after typing', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await adminCommunity(page)
    await page.goto('/community')
    await page.getByRole('button', { name: '글쓰기' }).click()
    await page.locator('.community-compose-title').click()
    // No wait: the autosave timer has not fired yet.
    await page.keyboard.type('방금 쓴 글')
    await page.getByRole('button', { name: '홈으로 이동' }).click()
    const dialog = page.locator('.coms-confirm-card')
    await expect(dialog).toContainText('저장하지 않은 내용이 있습니다')
    await expect(dialog).toContainText('임시 저장되어 있고')
    expect(await draftKeys(page)).toHaveLength(1)
    await dialog.getByRole('button', { name: '계속 작성' }).click()
    await expect(page).toHaveURL(/\/community$/)
    // A header menu item is a button that calls navigate() too.
    await page.getByRole('button', { name: '멤버', exact: true }).click()
    await page.getByRole('link', { name: /공지/ }).or(page.getByRole('button', { name: /^공지/ })).first().click()
    await expect(page.locator('.coms-confirm-card')).toContainText('저장하지 않은 내용이 있습니다')
    await page.locator('.coms-confirm-card').getByRole('button', { name: '떠나기' }).click()
    await expect(page).toHaveURL(/\/notices$/)
  })

  test('the leave dialog and the editor say so when the draft could not be saved', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.addInitScript(() => {
      const original = Storage.prototype.setItem
      Storage.prototype.setItem = function (key, value) {
        if (String(key).startsWith('kwcoms-draft:')) throw new DOMException('full', 'QuotaExceededError')
        return original.call(this, key, value)
      }
    })
    await adminCommunity(page)
    await page.goto('/community')
    await page.getByRole('button', { name: '글쓰기' }).click()
    await page.locator('.community-compose-title').click()
    await page.keyboard.type('저장 안 되는 글')
    await expect(page.getByText('임시 저장하지 못했어요')).toBeVisible()
    await page.getByRole('button', { name: '홈으로 이동' }).click()
    await expect(page.locator('.coms-confirm-card')).toContainText('임시 저장도 하지 못했습니다')
  })

  test('a quick-search result warns before leaving a dirty editor', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await dirtyPostEditor(page)
    await page.getByRole('button', { name: '빠른 이동 열기' }).click()
    await page.getByRole('combobox', { name: '어디로 갈까요?' }).fill('홈')
    await page.getByRole('option', { name: /^홈/ }).first().click()
    await expect(page.locator('.coms-confirm-card')).toContainText('저장하지 않은 내용이 있습니다')
    await page.locator('.coms-confirm-card').getByRole('button', { name: '계속 작성' }).click()
    await expect(page).toHaveURL(/\/community$/)
  })

  test('a notification row warns before leaving a dirty editor', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await adminCommunity(page)
    await page.route('**/api/notifications', (route) => route.fulfill({ json: [{ id: 81, message: '새 공지 알림', noticeId: 2, read: false, createdAt: new Date().toISOString() }] }))
    await page.route('**/api/notifications/summary', (route) => route.fulfill({ json: { unreadCount: 1 } }))
    await page.route('**/api/notifications/81/read', (route) => route.fulfill({ status: 204 }))
    await page.goto('/community')
    await page.getByRole('button', { name: '글쓰기' }).click()
    await page.locator('.community-compose-title').fill('알림을 누르기 전 쓴 글')
    await expect.poll(() => draftKeys(page)).toHaveLength(1)
    await page.getByRole('button', { name: /알림, 읽지 않음 1개/ }).click()
    await page.getByRole('dialog', { name: '알림' }).getByRole('button', { name: /새 공지 알림/ }).click()
    await expect(page.locator('.coms-confirm-card')).toContainText('저장하지 않은 내용이 있습니다')
    await page.locator('.coms-confirm-card').getByRole('button', { name: '계속 작성' }).click()
    await expect(page).toHaveURL(/\/community$/)
  })

  test('a phone menu item warns before leaving a dirty editor', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await dirtyPostEditor(page)
    await page.getByRole('button', { name: '메뉴 열기' }).click()
    await page.getByRole('dialog', { name: '메뉴' }).getByRole('button', { name: '공지', exact: true }).click()
    await expect(page.locator('.coms-confirm-card')).toContainText('저장하지 않은 내용이 있습니다')
    await page.locator('.coms-confirm-card').getByRole('button', { name: '계속 작성' }).click()
    await expect(page).toHaveURL(/\/community$/)
  })

  test('closing the tab with unsaved changes raises the browser prompt', async ({ page }) => {
    await adminCommunity(page)
    await page.goto('/community')
    await page.getByRole('button', { name: '글쓰기' }).click()
    await page.locator('.community-compose-title').click()
    await page.keyboard.type('작성 중')
    await expect.poll(() => draftKeys(page)).toHaveLength(1)
    // Headless Chrome shows no real prompt, so ask the page what its beforeunload handler does.
    const prevented = () => page.evaluate(() => {
      const event = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(event)
      return event.defaultPrevented
    })
    expect(await prevented()).toBe(true)
    await page.getByRole('button', { name: '취소' }).click()
    await page.locator('.coms-confirm-card').getByRole('button', { name: '떠나기' }).click()
    await expect.poll(prevented).toBe(false)
  })

  test('leaving the post form before autosave still keeps the draft', async ({ page }) => {
    await adminCommunity(page)
    await page.goto('/community')
    await page.getByRole('button', { name: '글쓰기' }).click()
    await page.locator('.community-compose-title').fill('빠른 취소 초안')
    await page.getByRole('button', { name: '취소' }).click()
    await expect(page.locator('.coms-confirm-card')).toContainText('저장하지 않은 내용이 있습니다')
    await page.locator('.coms-confirm-card').getByRole('button', { name: '떠나기' }).click()
    await expect.poll(() => draftKeys(page)).toHaveLength(1)
    await page.getByRole('button', { name: '글쓰기' }).click()
    await expect(inlineDraftNotice(page)).toBeVisible()
    await expect(page.locator('.community-compose-title')).toHaveValue('빠른 취소 초안')
  })

  test('browser Back preserves the latest draft through editor unmount', async ({ page }) => {
    await adminCommunity(page)
    await page.goto('/notices')
    await page.getByRole('button', { name: '멤버', exact: true }).click()
    await page.getByRole('link', { name: /커뮤니티/ }).or(page.getByRole('button', { name: /커뮤니티/ })).first().click()
    await expect(page).toHaveURL(/\/community$/)
    await page.getByRole('button', { name: '글쓰기' }).click()
    await expect(page.locator('.community-compose-editor [contenteditable="true"]')).toBeVisible()
    await page.clock.pauseAt(new Date('2026-11-10T09:00:00'))
    await page.locator('.community-compose-title').fill('뒤로가기 직전 초안')
    await page.goBack()
    await expect(page).toHaveURL(/\/notices$/)
    expect(await draftKeys(page)).toHaveLength(1)
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('kwcoms-draft:v1:2020123456:post:new')).title)).toBe('뒤로가기 직전 초안')
  })

  test('the post editor 목록 button warns before closing the dirty form', async ({ page }) => {
    await adminCommunity(page)
    await page.goto('/community')
    await page.getByRole('button', { name: '글쓰기' }).click()
    await page.locator('.community-compose-title').fill('목록으로 가기 전 초안')
    await page.getByRole('button', { name: '목록' }).click()
    await expect(page.locator('.coms-confirm-card')).toContainText('저장하지 않은 내용이 있습니다')
    await page.locator('.coms-confirm-card').getByRole('button', { name: '계속 작성' }).click()
    await expect(page.locator('.community-compose-title')).toHaveValue('목록으로 가기 전 초안')
    await page.getByRole('button', { name: '목록' }).click()
    await page.locator('.coms-confirm-card').getByRole('button', { name: '떠나기' }).click()
    await expect(page.getByRole('button', { name: '글쓰기' })).toBeVisible()
    expect(await draftKeys(page)).toHaveLength(1)
  })

  test('pagehide flushes the latest draft before the autosave interval', async ({ page }) => {
    await adminCommunity(page)
    await page.goto('/community')
    await page.getByRole('button', { name: '글쓰기' }).click()
    await page.locator('.community-compose-title').fill('페이지 숨김 초안')
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
    expect(await draftKeys(page)).toHaveLength(1)
  })

  test('hidden visibility flushes the latest draft before the autosave interval', async ({ page }) => {
    await adminCommunity(page)
    await page.goto('/community')
    await page.getByRole('button', { name: '글쓰기' }).click()
    await page.locator('.community-compose-title').fill('화면 숨김 초안')
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(await draftKeys(page)).toHaveLength(1)
  })

  test('the notice form keeps a draft too', async ({ page }) => {
    await mockAdminApis(page)
    await page.route('**/api/notices', (route) => route.fulfill({ json: [] }))
    await page.goto('/notices')
    await page.getByRole('button', { name: '공지 작성' }).click()
    await page.getByPlaceholder('제목', { exact: true }).fill('공지 초안')
    await expect.poll(() => draftKeys(page)).toHaveLength(1)
    await page.reload()
    await page.getByRole('button', { name: '공지 작성' }).click()
    await expect(inlineDraftNotice(page)).toBeVisible()
    await expect(page.getByPlaceholder('제목', { exact: true })).toHaveValue('공지 초안')
  })

  test('cancelling a new notice asks once and closes the form', async ({ page }) => {
    await mockAdminApis(page)
    await page.route('**/api/notices', (route) => route.fulfill({ json: [] }))
    await page.goto('/notices')
    await page.getByRole('button', { name: '공지 작성' }).click()
    await expect(page.locator('[contenteditable="true"]').last()).toBeVisible()
    await page.getByPlaceholder('제목', { exact: true }).fill('취소할 새 공지')
    await page.getByRole('button', { name: '취소' }).click()
    await expect(page.locator('.coms-confirm-card')).toHaveCount(1)
    await page.locator('.coms-confirm-card').getByRole('button', { name: '떠나기' }).click()
    await expect(page.locator('.coms-confirm-card')).toHaveCount(0)
    await expect(page.getByRole('button', { name: '공지 작성' })).toBeVisible()
    await expect(page.getByPlaceholder('제목', { exact: true })).toHaveCount(0)
  })

  test('cancelling an edited notice asks once and returns to its detail', async ({ page }) => {
    await noticesAsMember(page, { role: 'OFFICER', studentId: 'staff', permissions: ['notice.write'] })
    await page.goto('/notices/2')
    await page.getByRole('button', { name: '수정', exact: true }).click()
    await expect(page.locator('[contenteditable="true"]').last()).toBeVisible()
    await page.getByPlaceholder('제목', { exact: true }).fill('취소할 공지 수정')
    await page.getByRole('button', { name: '취소' }).click()
    await expect(page.locator('.coms-confirm-card')).toHaveCount(1)
    await page.locator('.coms-confirm-card').getByRole('button', { name: '떠나기' }).click()
    await expect(page.locator('.coms-confirm-card')).toHaveCount(0)
    await expect(page.getByRole('heading', { name: '이번 주 최신 공지' })).toBeVisible()
    await expect(page.getByPlaceholder('제목', { exact: true })).toHaveCount(0)
  })

  test('a restored post draft survives two autosave ticks without typing', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await adminCommunity(page)
    await page.goto('/community')
    await page.evaluate(() => localStorage.setItem('kwcoms-draft:v1:2020123456:post:new', JSON.stringify({
      title: '복원한 글', category: 'GENERAL', anonymousName: '',
      content: '[{"type":"text","content":"<p>복원한 본문</p>"}]', savedAt: Date.now(),
    })))
    let releaseEditor
    const editorGate = new Promise((resolve) => { releaseEditor = resolve })
    await page.route('**/assets/TiptapTextEditor-*.js', async (route) => { await editorGate; await route.continue() })
    await page.getByRole('button', { name: '글쓰기' }).click()
    await expect(inlineDraftNotice(page)).toBeVisible()
    await page.waitForTimeout(3300)
    expect(await draftKeys(page)).toHaveLength(1)
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('kwcoms-draft:v1:2020123456:post:new')).content)).toContain('복원한 본문')
    releaseEditor()
    await expect(page.locator('.community-compose-editor [contenteditable="true"]')).toContainText('복원한 본문')
    const bodyBox = await page.locator('.community-compose-editor [contenteditable="true"]').boundingBox()
    expect(bodyBox.x + bodyBox.width).toBeLessThanOrEqual(390)
    await page.reload()
    await page.getByRole('button', { name: '글쓰기' }).click()
    await expect(inlineDraftNotice(page)).toBeVisible()
    await expect(page.locator('.community-compose-title')).toHaveValue('복원한 글')
    await expect(page.locator('.community-compose-editor [contenteditable="true"]')).toContainText('복원한 본문')
    await page.locator('.community-compose-editor [contenteditable="true"]').fill('')
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('kwcoms-draft:v1:2020123456:post:new')).content)).not.toContain('복원한 본문')
    await page.reload()
    await page.getByRole('button', { name: '글쓰기' }).click()
    await expect(inlineDraftNotice(page)).toBeVisible()
    await expect(page.locator('.community-compose-editor [contenteditable="true"]')).toHaveText('')
  })

  test('a restored notice draft survives two autosave ticks without typing', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await mockAdminApis(page)
    await page.route('**/api/notices', (route) => route.fulfill({ json: [] }))
    await page.goto('/notices')
    await page.evaluate(() => localStorage.setItem('kwcoms-draft:v1:2020123456:notice:new', JSON.stringify({
      title: '복원한 공지', category: 'GENERAL', anonymousName: '',
      content: '[{"type":"text","content":"<p>복원한 공지 본문</p>"}]', savedAt: Date.now(),
    })))
    let releaseEditor
    const editorGate = new Promise((resolve) => { releaseEditor = resolve })
    await page.route('**/assets/TiptapTextEditor-*.js', async (route) => { await editorGate; await route.continue() })
    await page.getByRole('button', { name: '공지 작성' }).click()
    await expect(inlineDraftNotice(page)).toBeVisible()
    await page.waitForTimeout(3300)
    expect(await draftKeys(page)).toHaveLength(1)
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('kwcoms-draft:v1:2020123456:notice:new')).content)).toContain('복원한 공지 본문')
    releaseEditor()
    await expect(page.locator('[contenteditable="true"]').last()).toContainText('복원한 공지 본문')
    const bodyBox = await page.locator('[contenteditable="true"]').last().boundingBox()
    expect(bodyBox.x + bodyBox.width).toBeLessThanOrEqual(390)
    await page.reload()
    await page.getByRole('button', { name: '공지 작성' }).click()
    await expect(inlineDraftNotice(page)).toBeVisible()
    await expect(page.getByPlaceholder('제목', { exact: true })).toHaveValue('복원한 공지')
    await expect(page.locator('[contenteditable="true"]').last()).toContainText('복원한 공지 본문')
    await page.locator('[contenteditable="true"]').last().fill('')
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('kwcoms-draft:v1:2020123456:notice:new')).content)).not.toContain('복원한 공지 본문')
    await page.reload()
    await page.getByRole('button', { name: '공지 작성' }).click()
    await expect(inlineDraftNotice(page)).toBeVisible()
    await expect(page.locator('[contenteditable="true"]').last()).toHaveText('')
  })

  test('post editor logout waits for leave confirmation and never recreates its draft', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await adminCommunity(page)
    let logoutCalls = 0
    await page.route('**/api/auth/logout', (route) => { logoutCalls += 1; return route.fulfill({ status: 204 }) })
    await page.goto('/community')
    await page.getByRole('button', { name: '글쓰기' }).click()
    await page.locator('.community-compose-title').fill('로그아웃 전에 쓴 글')
    await expect.poll(() => memberKeys(page, '2020123456')).toContain('kwcoms-draft:v1:2020123456:post:new')
    await page.getByRole('button', { name: '로그아웃' }).click()
    await expect(page.locator('.coms-confirm-card')).toContainText('저장하지 않은 내용이 있습니다')
    expect(logoutCalls).toBe(0)
    await page.locator('.coms-confirm-card').getByRole('button', { name: '계속 작성' }).click()
    await expect(page.locator('.community-compose-title')).toHaveValue('로그아웃 전에 쓴 글')
    await page.getByRole('button', { name: '로그아웃' }).click()
    await page.locator('.coms-confirm-card').getByRole('button', { name: '떠나기' }).click()
    await expect.poll(() => logoutCalls).toBe(1)
    await expect.poll(() => memberKeys(page, '2020123456')).toEqual([])
    await page.waitForTimeout(3100)
    expect(await memberKeys(page, '2020123456')).toEqual([])
  })

  test('notice editor logout never recreates its draft or read marks', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await mockAdminApis(page)
    await page.route('**/api/notices', (route) => route.fulfill({ json: [] }))
    await page.route('**/api/auth/logout', (route) => route.fulfill({ status: 204 }))
    await page.goto('/notices')
    await page.getByRole('button', { name: '공지 작성' }).click()
    await expect(page.locator('[contenteditable="true"]').last()).toBeVisible()
    await page.getByPlaceholder('제목', { exact: true }).fill('로그아웃 전에 쓴 공지')
    await expect.poll(() => memberKeys(page, '2020123456')).toContain('kwcoms-draft:v1:2020123456:notice:new')
    await page.getByRole('button', { name: '로그아웃' }).click()
    await expect(page.locator('.coms-confirm-card')).toContainText('저장하지 않은 내용이 있습니다')
    await page.locator('.coms-confirm-card').getByRole('button', { name: '떠나기' }).click()
    await expect.poll(() => memberKeys(page, '2020123456')).toEqual([])
    await page.waitForTimeout(3100)
    expect(await memberKeys(page, '2020123456')).toEqual([])
  })
})

test.describe('account settings', () => {
  const SECTIONS = ['settings-profile', 'settings-notifications', 'settings-email', 'settings-password', 'settings-miniapps']

  test('desktop: sections are open, no developer wording, a closed section stays closed after reload', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await mockAdminApis(page)
    await page.goto('/settings')
    for (const id of SECTIONS) await expect(page.locator(`details#${id}`)).toHaveAttribute('open', '')
    await expect(page.getByText('입력 영역을 분리했습니다')).toHaveCount(0)
    await expect(page.getByText('따로 관리합니다')).toHaveCount(0)
    await page.locator('details#settings-email > summary').click()
    await expect(page.locator('details#settings-email')).not.toHaveAttribute('open', '')
    await page.reload()
    await expect(page.locator('details#settings-email')).not.toHaveAttribute('open', '')
    await expect(page.locator('details#settings-password')).toHaveAttribute('open', '')
  })

  test('phone: sections start collapsed, open by keyboard, and an anchor opens its section', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await mockAdminApis(page)
    await page.goto('/settings')
    await expect(page.locator('details#settings-password > summary')).toBeVisible()
    for (const id of SECTIONS) await expect(page.locator(`details#${id}`)).not.toHaveAttribute('open', '')
    // The budget is for the settings page itself; the site footer grows with every menu destination.
    expect(await page.evaluate(() => {
      const footer = document.querySelector('nav[aria-label="사이트맵"]')?.closest('footer')
      return document.documentElement.scrollHeight - (footer?.offsetHeight ?? 0)
    })).toBeLessThan(2200)

    await page.locator('details#settings-password > summary').focus()
    await page.keyboard.press('Enter')
    await expect(page.locator('details#settings-password')).toHaveAttribute('open', '')
    await expect(page.getByPlaceholder('현재 비밀번호를 입력하세요')).toBeVisible()

    await page.goto('/settings#settings-email')
    await expect(page.locator('details#settings-email')).toHaveAttribute('open', '')
    await expect(page.locator('details#settings-email > summary')).toBeFocused()
  })

  const discord = (page, json) => page.route('**/api/discord/status', (route) => route.fulfill({ json }))

  test('discord is a section like the others: listed, with the link state and the roles it gives', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await mockAdminApis(page)
    await discord(page, { enabled: true, linked: false, roles: { generation: '60기', status: '재학생', department: '컴퓨터정보공학부' }, blocker: null })
    await page.goto('/settings')
    const section = page.locator('details#settings-discord')
    await page.getByRole('navigation', { name: '설정 바로가기' }).getByRole('link', { name: '디스코드' }).click()
    await expect(section.locator('summary')).toBeFocused()
    await expect(section).toContainText('연결 안 됨')
    await expect(section).toContainText('60기, 재학생, 컴퓨터정보공학부')
    await expect(section.getByRole('button', { name: '디스코드 연결' })).toBeEnabled()
    // Quick jump finds it by the word people use.
    await page.keyboard.press('ControlOrMeta+k')
    await page.getByRole('dialog').getByRole('combobox').fill('디코')
    await expect(page.getByRole('dialog').getByRole('option', { name: /계정 설정/ })).toBeVisible()
  })

  test('discord says what is missing, and stays away when the server has no discord', async ({ page }) => {
    await mockAdminApis(page)
    await discord(page, { enabled: true, linked: true, roles: null, blocker: 'ROSTER' })
    await page.goto('/settings#settings-discord')
    const section = page.locator('details#settings-discord')
    await expect(section).toContainText('연결됨')
    await expect(section).toContainText('기수를 확인하지 못했어요')
    await expect(section.getByRole('button', { name: '역할 다시 맞추기' })).toBeDisabled()
    await discord(page, { enabled: false, linked: false, roles: null, blocker: null })
    const answered = page.waitForResponse('**/api/discord/status')
    await page.goto('/settings')
    await (await answered).finished()
    await expect(page.locator('details#settings-password')).toBeVisible()
    await page.waitForTimeout(300)
    await expect(section).toHaveCount(0)
    await expect(page.getByRole('link', { name: '디스코드', exact: true })).toHaveCount(0)
  })

  test('discord stays on the page while its status cannot be read, and opens up after the email is verified', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await mockAdminApis(page)
    const me = { id: 1, name: '관리자', studentId: '2020123456', profileId: 'a1d5n9m2qw', role: 'ADMIN', email: 'admin@example.com' }
    let verified = false
    await page.route('**/api/auth/me', (route) => route.fulfill({ json: { ...me, emailVerified: verified } }))
    await page.route('**/api/auth/email-verification/**', (route) => { verified = true; return route.fulfill({ json: { message: '이메일 인증이 완료되었습니다.' } }) })
    let mode = 'down'
    let release
    await page.route('**/api/discord/status', async (route) => {
      if (mode === 'down') return route.fulfill({ status: 500, json: {} })
      if (mode === 'slow') await new Promise((done) => { release = done })
      return route.fulfill({ json: { enabled: true, linked: false, roles: verified ? { generation: '60기', status: '재학생', department: null } : null, blocker: verified ? null : 'EMAIL' } })
    })
    await page.goto('/settings')
    const section = page.locator('details#settings-discord')
    const link = page.getByRole('navigation', { name: '설정 바로가기' }).getByRole('link', { name: '디스코드' })
    await expect(section).toContainText('연결 상태를 불러오지 못했습니다')
    mode = 'slow'
    await section.getByRole('button', { name: '다시 불러오기' }).click()
    await expect.poll(() => Boolean(release)).toBe(true)
    await expect(section).toBeVisible()
    await expect(link).toBeVisible()
    mode = 'up'
    release()
    await expect(section.getByRole('button', { name: '디스코드 연결' })).toBeDisabled()
    await page.getByPlaceholder('6자리 인증코드').fill('123456')
    await page.getByRole('button', { name: '인증 확인' }).click()
    await expect(section.getByRole('button', { name: '디스코드 연결' })).toBeEnabled()
    await expect(section).toContainText('60기, 재학생')
  })

  test('discord keeps its answer when the status fails afterwards, and ignores a state it did not start', async ({ page }) => {
    await mockAdminApis(page)
    let finished = 0
    await page.route('**/api/discord/status', (route) => route.fulfill({ status: 500, json: {} }))
    await page.route('**/api/discord/finish', (route) => { finished += 1; return route.fulfill({ json: { generation: '60기', status: '재학생', department: null } }) })
    await page.addInitScript(() => sessionStorage.setItem('coms.discord.state', 'coms-1'))
    const section = page.locator('details#settings-discord')
    await page.goto('/settings?code=abc&state=coms-other')
    await expect(section).toContainText('시간이 지났어요')
    expect(finished).toBe(0)
    await page.goto('/settings?code=abc&state=coms-1')
    await expect(section).toContainText('연결 상태를 불러오지 못했습니다')
    await expect(section.getByRole('status')).toHaveText('디스코드 역할을 맞췄어요.')
    expect(finished).toBe(1)
  })

  test('a status asked before the link and answered after it does not say the account is not linked', async ({ page }) => {
    await mockAdminApis(page)
    let linked = false
    let answerFirst
    let asked = 0
    await page.route('**/api/discord/status', async (route) => {
      asked += 1
      const json = { enabled: true, linked, roles: { generation: '60기', status: '재학생', department: null }, blocker: null }
      if (asked === 1) await new Promise((resolve) => { answerFirst = resolve })
      await route.fulfill({ json }).catch(() => {}) // the page may have dropped the request by now
    })
    await page.route('**/api/discord/finish', async (route) => {
      await expect.poll(() => asked).toBe(1)
      linked = true
      return route.fulfill({ json: { generation: '60기', status: '재학생', department: null } })
    })
    await page.addInitScript(() => sessionStorage.setItem('coms.discord.state', 'coms-1'))
    await page.goto('/settings?code=abc&state=coms-1')
    const section = page.locator('details#settings-discord')
    await expect(section.getByRole('status')).toHaveText('디스코드 역할을 맞췄어요.')
    answerFirst()
    await expect(section).toContainText('연결됨')
  })

  test('phone: coming back from discord opens the section with the result', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await mockAdminApis(page)
    let linked = false
    await page.route('**/api/discord/status', (route) => route.fulfill({ json: { enabled: true, linked, roles: { generation: '60기', status: '재학생', department: null }, blocker: null } }))
    await page.route('**/api/discord/finish', (route) => {
      expect(route.request().postDataJSON()).toEqual({ code: 'abc', state: 'coms-1' })
      linked = true
      return route.fulfill({ json: { generation: '60기', status: '재학생', department: null } })
    })
    await page.addInitScript(() => sessionStorage.setItem('coms.discord.state', 'coms-1'))
    await page.goto('/settings?code=abc&state=coms-1')
    const section = page.locator('details#settings-discord')
    await expect(section).toHaveAttribute('open', '')
    await expect(section.getByRole('status')).toHaveText('디스코드 역할을 맞췄어요.')
    await expect(section).toContainText('연결됨')
    await expect(section).toBeInViewport()
    await expect(page).toHaveURL(/\/settings#settings-discord$/)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
  })
})

test.describe('phone layouts', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('monthly calendar lists each event once on a phone', async ({ page }) => {
    await mockAdminApis(page)
    await page.clock.setFixedTime(new Date('2026-07-01T09:00:00'))
    await page.unroute('**/api/club-activities/schedule**')
    await page.route('**/api/club-activities/schedule**', (route) => {
      const url = new URL(route.request().url())
      const here = url.searchParams.get('year') === '2026' && url.searchParams.get('month') === '7'
      return route.fulfill({ json: here ? [{ recurringScheduleId: 3, date: '2026-07-06', title: '정기 회의', category: 'MEETING', startTime: '18:00', endTime: '19:00', location: '동아리방' }] : [] })
    })
    await page.addInitScript(() => localStorage.setItem('coms:calendar:view', 'grid')) // phones default to the list
    await page.goto('/monthly-calendar')
    await page.getByRole('button', { name: '6일 일정 보기', exact: true }).click()
    await expect(page.getByTestId('calendar-agenda')).toBeVisible()
    // One agenda for the picked day, and the event is a row there once, not again in a second list.
    await expect(page.getByTestId('calendar-agenda')).toHaveCount(1)
    await expect(page.getByTestId('calendar-agenda').locator('.cal-row').filter({ hasText: '정기 회의' })).toHaveCount(1)
    await expect(page.locator('.cal-row').filter({ hasText: '정기 회의' })).toHaveCount(1)
  })

  test('community: secondary actions live in one menu and the first post is on the first screen', async ({ page }) => {
    await mockAdminApis(page)
    const posts = [1, 2, 3].map((id) => ({ id, title: `첫 화면 글 ${id}`, content: '본문', category: 'GENERAL', authorName: '관리자', authorDisplayName: '관리자', authorStudentId: '2020123456', createdAt: '2026-06-22T01:00:00', viewCount: 0, upvotes: 0, downvotes: 0, myVote: 0, commentCount: 0 }))
    await page.route('**/api/community/posts{,?*}', (route) => route.fulfill({ json: posts }))
    await page.goto('/community')
    await expect(page.locator('.community-mobile-posts').getByText('첫 화면 글 1')).toBeVisible()
    await expect(page.getByRole('button', { name: '내 스크랩' })).toBeHidden()
    await page.getByLabel('더보기').click()
    await expect(page.getByRole('menuitem', { name: '내 스크랩' })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: '내 삭제 기록' })).toBeVisible()
    await page.getByLabel('더보기').click()
    // One pager (the bottom one) and the sort control shares a row with the search box.
    await expect(page.locator('.community-pagination:visible')).toHaveCount(1)
    const search = await page.getByPlaceholder('제목, 본문, 작성자 검색').boundingBox()
    const sort = await page.getByLabel('정렬').boundingBox()
    expect(Math.abs(search.y - sort.y)).toBeLessThan(12)
    const first = await page.locator('.community-mobile-posts').getByText('첫 화면 글 1').boundingBox()
    expect(first.y + first.height).toBeLessThan(844)
  })
})

test.describe('review fixes', () => {
  test('the post editor 본문 button warns before closing an edited draft', async ({ page }) => {
    await mockAdminApis(page)
    await page.route('**/api/community/posts/8', (route) => route.fulfill({ json: {
      id: 8, title: '서버 글', content: '<p>본문</p>', category: 'GENERAL',
      authorName: '관리자', authorStudentId: '2020123456', editable: true,
      createdAt: '2026-06-01T09:00:00', updatedAt: '2026-06-01T09:00:00',
      viewCount: 0, upvotes: 0, downvotes: 0, myVote: 0, commentCount: 0,
    } }))
    await page.route('**/api/community/posts/8/comments**', (route) => route.fulfill({ json: [] }))
    await page.goto('/community/8')
    await page.getByRole('button', { name: '수정', exact: true }).click()
    await page.locator('.community-compose-title').fill('수정 중인 글')
    await page.getByRole('button', { name: '본문', exact: true }).click()
    await expect(page.locator('.coms-confirm-card')).toContainText('저장하지 않은 내용이 있습니다')
    await page.locator('.coms-confirm-card').getByRole('button', { name: '계속 작성' }).click()
    await expect(page.locator('.community-compose-title')).toHaveValue('수정 중인 글')
  })

  test('an older post draft waits for the member before replacing newer server content', async ({ page }) => {
    await mockAdminApis(page)
    const post = {
      id: 8, title: '현재 서버 글', content: '<p>현재 본문</p>', category: 'GENERAL',
      authorName: '관리자', authorStudentId: '2020123456', editable: true,
      createdAt: '2026-06-01T09:00:00', updatedAt: '2026-06-10T09:00:00',
      viewCount: 0, upvotes: 0, downvotes: 0, myVote: 0, commentCount: 0,
    }
    await page.route('**/api/community/posts/8', (route) => route.fulfill({ json: post }))
    await page.route('**/api/community/posts/8/comments**', (route) => route.fulfill({ json: [] }))
    await page.clock.setFixedTime(new Date('2026-06-12T09:00:00'))
    await page.goto('/community/8')
    await page.evaluate(() => localStorage.setItem('kwcoms-draft:v1:2020123456:post:8', JSON.stringify({
      title: '오래된 글 초안', category: 'GENERAL', anonymousName: '', content: '',
      savedAt: new Date('2026-06-02T09:00:00').getTime(),
    })))
    await page.getByRole('button', { name: '수정', exact: true }).click()
    await expect(page.getByRole('alert').filter({ hasText: '임시 저장본의 기준과 현재 서버 내용이 달라요' })).toBeFocused()
    await expect(page.locator('.community-compose-title')).toHaveValue('현재 서버 글')
    await expect(page.locator('.community-compose-title')).toBeDisabled()
    await page.getByRole('button', { name: '임시 저장본 불러오기' }).click()
    await expect(page.locator('.community-compose-title')).toHaveValue('오래된 글 초안')
    await expect(page.locator('.community-compose-title')).toBeEnabled()
    await expect(page.locator('.community-compose-editor [contenteditable="true"]')).toHaveText('')
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('kwcoms-draft:v1:2020123456:post:8')).content)).not.toContain('현재 본문')
    await page.reload()
    await page.getByRole('button', { name: '수정', exact: true }).click()
    await expect(inlineDraftNotice(page)).toBeVisible()
    await expect(page.locator('.community-compose-editor [contenteditable="true"]')).toHaveText('')
  })

  test('a draft older than the server copy is offered, not applied; either choice works', async ({ page }) => {
    await noticesAsMember(page, { role: 'OFFICER', studentId: 'staff', permissions: ['notice.write'] })
    const edited = { ...noticeRows[1], updatedAt: '2026-06-10T09:00:00' }
    await page.route('**/api/notices/2', (route) => route.fulfill({ json: edited }))
    await page.addInitScript(() => {
      const key = 'kwcoms-draft:v1:staff:notice:2'
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ title: '오래된 임시 제목', category: 'GENERAL', anonymousName: '', content: '', savedAt: new Date('2026-06-02T09:00:00').getTime() + 0 }))
    })
    await page.clock.setFixedTime(new Date('2026-06-12T09:00:00'))
    await page.goto('/notices/2')
    await page.getByRole('button', { name: '수정', exact: true }).click()
    const input = page.getByPlaceholder('제목', { exact: true })
    await expect(page.getByRole('alert').filter({ hasText: '임시 저장본의 기준과 현재 서버 내용이 달라요' })).toBeFocused()
    await expect(input).toHaveValue('이번 주 최신 공지')
    await expect(input).toBeDisabled()
    await page.getByRole('button', { name: '임시 저장본 불러오기' }).click()
    await expect(input).toHaveValue('오래된 임시 제목')
    await expect(input).toBeEnabled()
    await expect(inlineDraftNotice(page)).toBeVisible()
    await expect(page.locator('[contenteditable="true"]').last()).toHaveText('')
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('kwcoms-draft:v1:staff:notice:2')).content)).not.toContain('이번 주 최신 공지 본문')
    await page.reload()
    await page.getByRole('button', { name: '수정', exact: true }).click()
    await expect(inlineDraftNotice(page)).toBeVisible()
    await expect(page.locator('[contenteditable="true"]').last()).toHaveText('')
  })

  test('choosing 현재 내용 유지 discards the old draft', async ({ page }) => {
    await noticesAsMember(page, { role: 'OFFICER', studentId: 'staff', permissions: ['notice.write'] })
    await page.route('**/api/notices/2', (route) => route.fulfill({ json: { ...noticeRows[1], updatedAt: '2026-06-10T09:00:00' } }))
    await page.addInitScript(() => {
      localStorage.setItem('kwcoms-draft:v1:staff:notice:2', JSON.stringify({ title: '오래된 임시 제목', category: 'GENERAL', anonymousName: '', content: '', savedAt: new Date('2026-06-02T09:00:00').getTime() }))
    })
    await page.clock.setFixedTime(new Date('2026-06-12T09:00:00'))
    await page.goto('/notices/2')
    await page.getByRole('button', { name: '수정', exact: true }).click()
    await page.getByRole('button', { name: '현재 내용 유지, 임시 저장본 삭제' }).click()
    await expect(page.getByPlaceholder('제목', { exact: true })).toHaveValue('이번 주 최신 공지')
    expect(await draftKeys(page)).toHaveLength(0)
    await expect(page.locator('[contenteditable="true"]').last()).toBeVisible()
    await page.waitForTimeout(3300)
    expect(await draftKeys(page)).toHaveLength(0)
  })

  test('logging out removes this member\'s drafts and notice marks; another member starts fresh', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await noticesAsMember(page)
    await page.route('**/api/auth/logout', (route) => route.fulfill({ status: 204 }))
    await page.addInitScript(() => {
      if (sessionStorage.getItem('seeded')) return
      sessionStorage.setItem('seeded', '1')
      localStorage.setItem('kwcoms-draft:v1:2023000002:post:new', JSON.stringify({ title: 'a', category: 'GENERAL', anonymousName: '', content: '', savedAt: Date.now() }))
      localStorage.setItem('kwcoms-draft:v1:other:post:new', JSON.stringify({ title: 'b', category: 'GENERAL', anonymousName: '', content: '', savedAt: Date.now() }))
      localStorage.setItem('kwcoms-notice-read:v1:other', JSON.stringify({ seenAt: 1, lastVisit: Date.now(), readIds: [] }))
    })
    await page.goto('/notices')
    // Another member's old read marks must not give this member dots (first visit shows none).
    await expect(page.locator('tbody tr').first()).toBeVisible()
    await expect(page.locator('[data-notice-new]:visible')).toHaveCount(0)
    await page.getByRole('button', { name: '로그아웃' }).click()
    await expect.poll(() => memberKeys(page, '2023000002')).toEqual([])
    expect(await page.evaluate(() => localStorage.getItem('kwcoms-draft:v1:other:post:new'))).not.toBeNull()
  })

  test('an event that fails to load shows the error with retry; loading and not-found stay separate', async ({ page }) => {
    await signedInMember(page)
    // The list does not contain the event, so the page has nothing to show while the detail loads.
    await page.route('**/api/club-events', (route) => route.fulfill({ status: 200, json: events.filter((item) => item.id !== 7) }))
    let attempts = 0
    await page.route(/\/api\/club-events\/7$/, async (route) => {
      attempts += 1
      if (attempts === 1) { await new Promise((resolve) => setTimeout(resolve, 600)); return route.fulfill({ status: 500, json: { message: 'boom' } }) }
      return route.fulfill({ status: 200, json: events.find((item) => item.id === 7) })
    })
    await page.goto('/activity-events/7')
    await expect(page.getByText('이벤트를 여는 중...')).toBeVisible()
    await expect(page.locator('[data-event-error]')).toContainText('이벤트를 불러오지 못했습니다.')
    await expect(page.getByRole('button', { name: '이벤트 목록으로' })).toBeVisible()
    await expect(page.getByText('이벤트를 찾을 수 없습니다.')).toHaveCount(0)
    await page.getByRole('button', { name: '다시 불러오기' }).click()
    await expect(page.getByRole('heading', { name: '봄 MT', level: 2 })).toBeVisible()
  })

  test('a failed event detail overrides a stale copy from the list', async ({ page }) => {
    await signedInMember(page)
    await mockEvents(page)
    await page.route(/\/api\/club-events\/7$/, (route) => route.fulfill({ status: 500, json: { message: 'boom' } }))
    await page.goto('/activity-events/7')
    await expect(page.locator('[data-event-error]')).toContainText('이벤트를 불러오지 못했습니다.')
    await expect(page.getByRole('heading', { name: '봄 MT', level: 2 })).toHaveCount(0)
    await expect(page.getByRole('button', { name: '다시 불러오기' })).toBeVisible()
    await page.getByRole('button', { name: '이벤트 목록으로' }).click()
    await expect(page).toHaveURL(/\/activity-events$/)
  })

  test('phone: an unverified e-mail opens its section and shows 미인증 in the summary', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await mockAdminApis(page)
    await signInHint(page)
    await page.route('**/api/auth/me', (route) => route.fulfill({ json: { id: 1, name: '관리자', studentId: '2020123456', role: 'ADMIN', emailVerified: false, email: 'a@b.c' } }))
    await page.goto('/settings')
    await expect(page.locator('details#settings-email')).toHaveAttribute('open', '')
    await expect(page.locator('details#settings-email > summary')).toContainText('미인증')
    await page.locator('details#settings-email > summary').click()
    await expect(page.locator('details#settings-email')).not.toHaveAttribute('open', '')
    await expect(page.locator('details#settings-email > summary')).toContainText('미인증')
    await expect(page.locator('details#settings-password')).not.toHaveAttribute('open', '')
  })

  test('the community overflow menu is a real menu button', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await mockAdminApis(page)
    await page.route('**/api/community/posts{,?*}', (route) => route.fulfill({ json: [] }))
    await page.route('**/api/community/posts/bookmarked/me?*', (route) => route.fulfill({ json: [] }))
    await page.goto('/community')
    const button = page.getByRole('button', { name: '더보기' })
    await expect(button).toHaveAttribute('aria-haspopup', 'menu')
    await expect(button).toHaveAttribute('aria-expanded', 'false')
    await button.click()
    await expect(button).toHaveAttribute('aria-expanded', 'true')
    await expect(page.getByRole('menuitem')).toHaveCount(2)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('menu')).toHaveCount(0)
    await expect(button).toBeFocused()
    await button.click()
    await page.getByRole('heading', { level: 1 }).click()
    await expect(page.getByRole('menu')).toHaveCount(0)
    await button.click()
    await page.getByRole('menuitem', { name: '내 스크랩' }).click()
    await expect(page.getByRole('menu')).toHaveCount(0)
    await expect(page).toHaveURL(/\/community\/bookmarks$/)
    await expect(page.getByRole('heading', { name: '내 스크랩', level: 1 })).toBeVisible()
    await expect(page.getByText('스크랩한 글이 없습니다.')).toBeVisible()
  })

  test('the restored-draft notice and 모두 읽음 are announced in the polite live region', async ({ page }) => {
    await noticesAsMember(page)
    await page.addInitScript(() => {
      if (!localStorage.getItem('kwcoms-notice-read:v1:2023000002')) localStorage.setItem('kwcoms-notice-read:v1:2023000002', JSON.stringify({ seenAt: new Date('2026-04-01T00:00:00').getTime(), lastVisit: Date.now(), readIds: [] }))
    })
    await page.goto('/notices')
    await page.getByRole('button', { name: '모두 읽음' }).click()
    await expect(page.getByRole('region', { name: '알림' })).toContainText('모든 공지를 읽음으로 표시했습니다.')
  })

  test('a restored draft is announced and its delete button names the draft', async ({ page }) => {
    await mockAdminApis(page)
    await page.route('**/api/notices', (route) => route.fulfill({ json: [] }))
    await page.goto('/notices')
    await page.evaluate(() => localStorage.setItem('kwcoms-draft:v1:2020123456:notice:new', JSON.stringify({
      title: '읽어줄 공지', category: 'GENERAL', anonymousName: '', content: '', savedAt: Date.now(),
    })))
    await page.getByRole('button', { name: '공지 작성' }).click()
    await expect(inlineDraftNotice(page)).toBeVisible()
    await expect(page.getByRole('region', { name: '알림' })).toContainText('임시 저장된 글을 불러왔어요')
    await expect(page.getByRole('button', { name: '임시 저장본 삭제' })).toBeVisible()
  })

  test('an editor ignores shared anon drafts until a member id is known', async ({ page }) => {
    await mockAdminApis(page)
    let authLoads = 0
    await signInHint(page)
    await page.route('**/api/auth/me', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 500))
      authLoads += 1
      return route.fulfill({ json: { id: 1, name: '관리자', ...(authLoads > 1 ? { studentId: '2020123456' } : {}), role: 'ADMIN', emailVerified: true } })
    })
    await page.route('**/api/notices', (route) => route.fulfill({ json: [] }))
    await page.addInitScript(() => {
      if (sessionStorage.getItem('drafts-seeded')) return
      sessionStorage.setItem('drafts-seeded', '1')
      localStorage.setItem('kwcoms-draft:v1:anon:notice:new', JSON.stringify({ title: '다른 사람의 초안', category: 'GENERAL', anonymousName: '', content: '', savedAt: Date.now() }))
      localStorage.setItem('kwcoms-draft:v1:2020123456:notice:new', JSON.stringify({ title: '내 초안', category: 'GENERAL', anonymousName: '', content: '', savedAt: Date.now() }))
    })
    await page.goto('/notices')
    await page.getByRole('button', { name: '공지 작성' }).click()
    const title = page.getByPlaceholder('제목', { exact: true })
    await expect(inlineDraftNotice(page)).toHaveCount(0)
    await expect(title).toHaveCount(0)
    await page.waitForTimeout(1800)
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('kwcoms-draft:v1:anon:notice:new')).title)).toBe('다른 사람의 초안')
    await page.reload()
    await page.getByRole('button', { name: '공지 작성' }).click()
    await expect(inlineDraftNotice(page)).toBeVisible()
    await expect(title).toHaveValue('내 초안')
  })
})

test.describe('review regressions', () => {
  for (const editor of ['post', 'notice']) {
    test(`review regression: another tab logout stops the ${editor} editor and clears member storage`, async ({ page, context }) => {
      await page.setViewportSize({ width: 1440, height: 900 })
      await mockAdminApis(page)
      await page.route('**/api/notices', (route) => route.fulfill({ json: [] }))
      await page.route('**/api/community/posts{,?*}', (route) => route.fulfill({ json: [] }))
      await page.goto('/notices')
      await expect.poll(() => memberKeys(page, '2020123456')).toContain('kwcoms-notice-read:v1:2020123456')
      if (editor === 'post') {
        await page.goto('/community')
        await page.getByRole('button', { name: '글쓰기' }).click()
        await page.locator('.community-compose-title').fill('다른 탭 로그아웃 전 글')
      } else {
        await page.getByRole('button', { name: '공지 작성' }).click()
        await page.getByPlaceholder('제목', { exact: true }).fill('다른 탭 로그아웃 전 공지')
      }
      const draftKey = `kwcoms-draft:v1:2020123456:${editor}:new`
      await expect.poll(() => memberKeys(page, '2020123456')).toContain(draftKey)
      await page.getByRole('button', { name: '홈으로 이동' }).click()
      await expect(page.locator('.coms-confirm-card')).toBeVisible()

      const otherTab = await context.newPage()
      await mockAdminApis(otherTab)
      let loggedOut = false
      let markLogoutStarted
      const logoutStarted = new Promise((resolve) => { markLogoutStarted = resolve })
      let releaseLogout
      const logoutRelease = new Promise((resolve) => { releaseLogout = resolve })
      await otherTab.route('**/api/auth/me', (route) => loggedOut
        ? route.fulfill({ status: 401, json: { message: 'Unauthorized' } })
        : route.fallback())
      await otherTab.route('**/api/auth/logout', async (route) => {
        markLogoutStarted()
        await logoutRelease
        loggedOut = true
        await route.fulfill({ status: 204 })
      })
      await otherTab.goto('/settings')
      const logoutClick = otherTab.getByRole('button', { name: '로그아웃' }).click()
      await logoutStarted
      try {
        await expect(page.getByRole('alert').filter({ hasText: '다른 탭에서 로그인 상태가 변경되었습니다' })).toBeVisible()
        await expect(page.locator('.coms-confirm-card')).toHaveCount(0)
        await expect(page.getByPlaceholder('제목', { exact: true })).toBeDisabled()
      } finally {
        releaseLogout()
        await logoutClick
      }
      if (editor === 'post') await expectMembersGate(page, '/community')
      else await expect(page.getByText('공개된 공지만 표시됩니다.')).toBeVisible()
      await expect(page.getByPlaceholder('제목', { exact: true })).toHaveCount(0)
      await expect.poll(() => memberKeys(page, '2020123456')).toEqual([])
      await page.waitForTimeout(3300)
      await page.evaluate(() => {
        document.dispatchEvent(new Event('input', { bubbles: true }))
        window.dispatchEvent(new Event('pagehide'))
      })
      expect(await memberKeys(page, '2020123456')).toEqual([])
      // /me still returns A in this fixture: reloading alone must not re-arm the ended tab.
      await signInHint(page)
      await page.reload()
      await page.getByRole('button', { name: editor === 'post' ? '글쓰기' : '공지 작성' }).click()
      await expect(page.getByRole('alert').filter({ hasText: '다른 탭에서 로그인 상태가 변경되었습니다' })).toBeVisible()
      await page.waitForTimeout(3300)
      expect(await memberKeys(page, '2020123456')).toEqual([])
      await otherTab.close()
    })
  }

  test('review regression: another member opening a tab fences off the old post editor', async ({ page, context }) => {
    await mockAdminApis(page)
    await page.route('**/api/community/posts{,?*}', (route) => route.fulfill({ json: [] }))
    await page.goto('/community')
    await page.getByRole('button', { name: '글쓰기' }).click()
    await page.locator('.community-compose-title').fill('A 회원 초안')
    await expect.poll(() => memberKeys(page, '2020123456')).toContain('kwcoms-draft:v1:2020123456:post:new')
    const otherTab = await context.newPage()
    await mockAdminApis(otherTab)
    await signInHint(otherTab)
    await otherTab.route('**/api/auth/me', (route) => route.fulfill({ json: {
      id: 2, studentId: '2023000002', name: '다른 회원', role: 'USER', emailVerified: true,
    } }))
    await otherTab.goto('/settings')
    await expect(page.getByRole('alert').filter({ hasText: '다른 탭에서 로그인 상태가 변경되었습니다' })).toBeVisible()
    await page.waitForTimeout(3300)
    const before = await page.evaluate(() => localStorage.getItem('kwcoms-draft:v1:2020123456:post:new'))
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
    expect(await page.evaluate(() => localStorage.getItem('kwcoms-draft:v1:2020123456:post:new'))).toBe(before)
    await otherTab.close()
  })

  test('review regression: post autosave keeps R1 as its base after server R2', async ({ page }) => {
    await mockAdminApis(page)
    const post = {
      id: 8, title: 'R1 서버 글', content: '<p>R1 본문</p>', category: 'GENERAL',
      authorName: '관리자', authorStudentId: '2020123456', editable: true,
      createdAt: '2026-11-01T09:00:00', updatedAt: '2026-11-01T09:00:00',
      viewCount: 0, upvotes: 0, downvotes: 0, myVote: 0, commentCount: 0,
    }
    await page.route('**/api/community/posts/8', (route) => route.fulfill({ json: post }))
    await page.route('**/api/community/posts/8/comments**', (route) => route.fulfill({ json: [] }))
    await page.clock.setFixedTime(new Date('2026-11-11T12:00:00'))
    await page.goto('/community/8')
    await page.getByRole('button', { name: '수정', exact: true }).click()
    await page.locator('.community-compose-title').fill('R1 기반 초안')
    const draft = () => page.evaluate(() => JSON.parse(localStorage.getItem('kwcoms-draft:v1:2020123456:post:8') || 'null'))
    await expect.poll(draft).toMatchObject({ title: 'R1 기반 초안', baseRevision: post.updatedAt })
    post.title = 'R2 서버 글'
    post.content = '<p>R2 본문</p>'
    post.updatedAt = '2026-11-11T10:00:00'
    await page.waitForTimeout(3300)
    expect((await draft()).baseRevision).toBe('2026-11-01T09:00:00')
    expect((await draft()).savedAt).toBeGreaterThan(new Date(post.updatedAt).getTime())
    await page.reload()
    await page.getByRole('button', { name: '수정', exact: true }).click()
    await expect(page.getByRole('button', { name: '임시 저장본 불러오기' })).toBeVisible()
    await expect(page.locator('.community-compose-title')).toHaveValue('R2 서버 글')
    await expect(page.locator('.community-compose-title')).toBeDisabled()
  })

  test('review regression: notice autosave keeps R1 as its base after server R2', async ({ page }) => {
    await noticesAsMember(page, { role: 'OFFICER', studentId: 'staff', permissions: ['notice.write'] })
    const edited = { ...noticeRows[1], title: 'R1 서버 공지', content: '<p>R1 본문</p>', updatedAt: '2026-11-01T09:00:00' }
    await page.route('**/api/notices/2', (route) => route.fulfill({ json: edited }))
    await page.clock.setFixedTime(new Date('2026-11-11T12:00:00'))
    await page.goto('/notices/2')
    await page.getByRole('button', { name: '수정', exact: true }).click()
    await page.getByPlaceholder('제목', { exact: true }).fill('R1 기반 공지 초안')
    const draft = () => page.evaluate(() => JSON.parse(localStorage.getItem('kwcoms-draft:v1:staff:notice:2') || 'null'))
    await expect.poll(draft).toMatchObject({ title: 'R1 기반 공지 초안', baseRevision: edited.updatedAt })
    edited.title = 'R2 서버 공지'
    edited.content = '<p>R2 본문</p>'
    edited.updatedAt = '2026-11-11T10:00:00'
    await page.waitForTimeout(3300)
    expect((await draft()).baseRevision).toBe('2026-11-01T09:00:00')
    expect((await draft()).savedAt).toBeGreaterThan(new Date(edited.updatedAt).getTime())
    await page.reload()
    await page.getByRole('button', { name: '수정', exact: true }).click()
    await expect(page.getByRole('button', { name: '임시 저장본 불러오기' })).toBeVisible()
    await expect(page.getByPlaceholder('제목', { exact: true })).toHaveValue('R2 서버 공지')
    await expect(page.getByPlaceholder('제목', { exact: true })).toBeDisabled()
  })

  test('review regression: Back retires a pending post leave confirmation', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await mockAdminApis(page)
    await page.route('**/api/community/posts{,?*}', (route) => route.fulfill({ json: [] }))
    await page.goto('/notices')
    await page.getByRole('button', { name: '멤버', exact: true }).click()
    await page.getByRole('link', { name: /커뮤니티/ }).or(page.getByRole('button', { name: /커뮤니티/ })).first().click()
    await page.getByRole('button', { name: '글쓰기' }).click()
    await page.locator('.community-compose-title').fill('뒤로 가기 전 초안')
    await page.getByRole('button', { name: '홈으로 이동' }).click()
    await expect(page.locator('.coms-confirm-card')).toContainText('저장하지 않은 내용이 있습니다')
    await page.goBack()
    await expect(page).toHaveURL(/\/notices$/)
    const dialog = page.locator('.coms-confirm-card')
    if (await dialog.isVisible()) await dialog.getByRole('button', { name: '떠나기' }).click()
    await expect(page).toHaveURL(/\/notices$/)
    await expect(dialog).toHaveCount(0)
  })

  test('review regression: Forward retires a pending notice leave confirmation', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await mockAdminApis(page)
    await page.route('**/api/notices', (route) => route.fulfill({ json: [] }))
    await page.goto('/notices')
    await page.getByRole('button', { name: '멤버', exact: true }).click()
    await page.getByRole('link', { name: /커뮤니티/ }).or(page.getByRole('button', { name: /커뮤니티/ })).first().click()
    await page.goBack()
    await expect(page).toHaveURL(/\/notices$/)
    await page.getByRole('button', { name: '공지 작성' }).click()
    await page.getByPlaceholder('제목', { exact: true }).fill('앞으로 가기 전 공지')
    await page.getByRole('button', { name: '홈으로 이동' }).click()
    await expect(page.locator('.coms-confirm-card')).toContainText('저장하지 않은 내용이 있습니다')
    await page.goForward()
    await expect(page).toHaveURL(/\/community$/)
    const dialog = page.locator('.coms-confirm-card')
    if (await dialog.isVisible()) await dialog.getByRole('button', { name: '떠나기' }).click()
    await expect(page).toHaveURL(/\/community$/)
    await expect(dialog).toHaveCount(0)
  })

  test('review regression: unavailable session storage keeps editing and warns before leaving', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.addInitScript(() => {
      const original = Storage.prototype.setItem
      Storage.prototype.setItem = function (key, value) {
        if (String(key).startsWith('kwcoms-member-')) throw new DOMException('blocked', 'QuotaExceededError')
        return original.call(this, key, value)
      }
    })
    await mockAdminApis(page)
    await page.route('**/api/community/posts{,?*}', (route) => route.fulfill({ json: [] }))
    await page.goto('/community')
    await page.getByRole('button', { name: '글쓰기' }).click()
    await page.locator('.community-compose-title').fill('저장소가 막혀도 편집 중')
    await expect(page.locator('.community-compose-title')).toBeEnabled()
    await expect(page.getByText('임시 저장하지 못했어요')).toBeVisible()
    await expect(page.getByRole('alert').filter({ hasText: '다른 탭에서 로그인 상태가 변경되었습니다' })).toHaveCount(0)
    await page.getByRole('button', { name: '홈으로 이동' }).click()
    await expect(page.locator('.coms-confirm-card')).toContainText('임시 저장도 하지 못했습니다')
    await page.locator('.coms-confirm-card').getByRole('button', { name: '계속 작성' }).click()
    await expect(page).toHaveURL(/\/community$/)
  })
})
