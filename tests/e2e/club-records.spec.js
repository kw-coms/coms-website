import { expect, test } from '@playwright/test'
import { asMember, mockAdminApis, mockOptionalApis } from './visualSupport.js'

test.use({ reducedMotion: 'reduce', serviceWorkers: 'block' })

// 가상의 이름과 대회만 쓴다.
const record = (id, patch = {}) => ({
  id, title: 'UCPC 2026', category: 'ALGORITHM', awardedOn: '2026-08-20', award: '은상', medal: 'SILVER', teamName: '비트',
  linkUrl: 'https://example.com/ucpc', hasPhoto: false, status: 'APPROVED', rejectReason: null,
  members: [{ studentId: null, name: '가나다' }, { studentId: null, name: '외부 참가자' }], ...patch,
})
const OVERVIEW = {
  records: [
    record(1),
    record(2, { title: 'CTF 본선', category: 'SECURITY', award: '대상', medal: 'GOLD', awardedOn: '2026-05-02', teamName: null, linkUrl: null, hasPhoto: true }),
    record(3, { title: '교내 해커톤', category: 'HACKATHON', award: '장려상', medal: 'NONE', awardedOn: '2025-11-09', members: [{ studentId: null, name: '라마바' }] }),
  ],
  stats: { total: 3, thisYear: 2, gold: 1, silver: 1, bronze: 0 },
}
// A 1x1 JPEG, enough for <img> to load.
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64')

async function mockRecords(page, overview = OVERVIEW) {
  await page.route('**/api/records/*/photo*', (route) => route.fulfill({ status: 200, contentType: 'image/jpeg', body: JPEG }))
  await page.route('**/api/records', (route) => route.fulfill({ json: overview }))
  await page.route('**/api/records/mine', (route) => route.fulfill({ json: [] }))
}

const noHorizontalScroll = async (page) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
}

test('the list groups records by year, filters by category and searches', async ({ page }) => {
  await mockOptionalApis(page)
  await mockRecords(page)
  await page.goto('/records')

  await expect(page.getByRole('heading', { name: '수상 기록', level: 1 })).toBeVisible()
  const stats = page.getByRole('term').filter({ hasText: /전체 수상|올해|메달/ })
  await expect(stats).toHaveCount(3)
  await expect(page.getByLabel('수상 요약')).toContainText('3건')
  await expect(page.getByLabel('수상 요약')).toContainText('금 1')
  await expect(page.getByRole('heading', { name: /^2026/ })).toBeVisible()
  await expect(page.getByRole('heading', { name: /^2025/ })).toBeVisible()
  await expect(page.getByRole('article')).toHaveCount(3)

  await page.getByRole('button', { name: '보안/CTF', exact: true }).click()
  await expect(page.getByRole('article')).toHaveCount(1)
  await expect(page.getByRole('article')).toContainText('CTF 본선')

  await page.getByRole('button', { name: '전체', exact: true }).click()
  await page.getByRole('searchbox', { name: '수상 기록 검색' }).fill('라마바')
  await expect(page.getByRole('article')).toHaveCount(1)
  await expect(page.getByRole('article')).toContainText('교내 해커톤')
  await page.getByRole('searchbox', { name: '수상 기록 검색' }).fill('없는 대회')
  await expect(page.getByText('조건에 맞는 기록이 없어요.')).toBeVisible()
})

test('a member submits a record that waits for approval, and a guest cannot', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await mockRecords(page)
  let sent = null
  await page.route('**/api/records/submissions', async (route) => {
    sent = route.request().postDataJSON()
    await route.fulfill({ json: record(9, { ...sent, status: 'PENDING', members: [{ studentId: null, name: '외부 참가자' }], hasPhoto: false }) })
  })
  await page.route('**/api/records/mine', (route) => route.fulfill({ json: sent ? [record(9, { title: sent.title, status: 'PENDING' })] : [] }))

  await page.goto('/records')
  await page.getByRole('button', { name: '기록 올리기' }).click()
  const form = page.getByRole('form', { name: '수상 기록' })
  await form.getByLabel('대회·행사 이름').fill('SCPC 2026')
  await form.getByLabel('성적').fill('3위')
  await form.getByLabel('팀원 1 이름').fill('외부 참가자')
  await form.getByRole('button', { name: '승인 요청 보내기' }).click()

  await expect.poll(() => sent?.title).toBe('SCPC 2026')
  expect(sent.members).toEqual([{ studentId: '', name: '외부 참가자' }])
  await expect(page.getByLabel('내가 올린 기록')).toContainText('승인 대기')
})

test('after a failed photo the saved record is locked and only the photo is sent again', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await mockRecords(page)
  let submissions = 0
  let uploads = 0
  await page.route('**/api/records/submissions', async (route) => {
    submissions += 1
    await route.fulfill({ json: record(9, { title: 'SCPC 2026', status: 'PENDING', hasPhoto: false }) })
  })
  await page.route('**/api/records/9/photo', async (route) => {
    uploads += 1
    if (uploads === 1) return route.fulfill({ status: 500, json: { message: '사진을 저장하지 못했습니다.' } })
    return route.fulfill({ json: record(9, { title: 'SCPC 2026', status: 'PENDING', hasPhoto: true }) })
  })

  await page.goto('/records')
  await page.getByRole('button', { name: '기록 올리기' }).click()
  const form = page.getByRole('form', { name: '수상 기록' })
  await form.getByLabel('대회·행사 이름').fill('SCPC 2026')
  await form.getByLabel('성적').fill('3위')
  await form.getByLabel('팀원 1 이름').fill('외부 참가자')
  await form.locator('input[type=file]').setInputFiles({ name: 'team.jpg', mimeType: 'image/jpeg', buffer: JPEG })
  await form.getByRole('button', { name: '승인 요청 보내기' }).click()

  await expect.poll(() => uploads).toBe(1)
  await expect(form.getByText('사진만 다시 보냅니다')).toBeVisible()
  await expect(form.getByLabel('대회·행사 이름')).toBeDisabled()
  await form.locator('input[type=file]').setInputFiles({ name: 'team.jpg', mimeType: 'image/jpeg', buffer: JPEG })
  await form.getByRole('button', { name: '사진 다시 보내기' }).click()
  await expect.poll(() => uploads).toBe(2)
  expect(submissions).toBe(1)
})

test('a guest sees the list but no submit button', async ({ page }) => {
  await mockOptionalApis(page)
  await mockRecords(page)
  await page.goto('/records')
  await expect(page.getByRole('article')).toHaveCount(3)
  await expect(page.getByRole('button', { name: '기록 올리기' })).toHaveCount(0)
})

test('the page fits a phone without sideways scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockOptionalApis(page)
  await asMember(page)
  await mockRecords(page, { ...OVERVIEW, records: [record(5, { title: '아주아주아주아주아주아주아주아주아주아주아주 긴 대회 이름 입니다 정말로 깁니다', teamName: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' }), ...OVERVIEW.records] })
  await page.goto('/records')
  await expect(page.getByRole('article').first()).toBeVisible()
  await noHorizontalScroll(page)
  await page.getByRole('button', { name: '기록 올리기' }).click()
  await expect(page.getByRole('form', { name: '수상 기록' })).toBeVisible()
  await noHorizontalScroll(page)
})

test('the archive shows a card per cohort and leaves out numbers it cannot compute', async ({ page }) => {
  await mockOptionalApis(page)
  await page.route('**/api/cohorts', (route) => route.fulfill({ json: [
    { generation: '60', year: 2026, summary: '처음 대회에 나간 해', hasCover: false, members: 14, projects: 3, studyGroups: 2, events: 5, awards: 4 },
    { generation: '59', year: null, summary: null, hasCover: false, members: 9, projects: 1, studyGroups: 0, events: null, awards: 0 },
  ] }))
  await page.route('**/api/cohorts/60', (route) => route.fulfill({ json: {
    card: { generation: '60', year: 2026, summary: '처음 대회에 나간 해', hasCover: false, members: 14, projects: 3, studyGroups: 2, events: 5, awards: 4 },
    projects: [{ id: 1, title: '동아리 앱', sub: 'APP', url: '/projects' }], awards: [record(1)],
    events: [{ id: 3, title: '개강 총회', sub: '2026-03-04', url: '/activities' }], albums: [{ id: 8, title: '해커톤 현장', sub: null, url: '/albums/8' }],
  } }))
  await page.goto('/cohorts')

  await expect(page.getByRole('heading', { name: '기수 아카이브', level: 1 })).toBeVisible()
  const cards = page.getByRole('list', { name: '기수 목록' }).getByRole('link')
  await expect(cards).toHaveCount(2)
  await expect(cards.nth(0)).toContainText('처음 대회에 나간 해')
  await expect(cards.nth(0)).toContainText('진행한 행사')
  await expect(cards.nth(1)).not.toContainText('진행한 행사')

  await cards.nth(0).click()
  await expect(page).toHaveURL(/\/cohorts\/60$/)
  await expect(page.getByRole('heading', { name: '60기', level: 1 })).toBeVisible()
  await expect(page.getByRole('region', { name: '프로젝트' })).toContainText('동아리 앱')
  await expect(page.getByRole('region', { name: '수상' })).toContainText('UCPC 2026')
  await expect(page.getByRole('region', { name: '사진첩' })).toContainText('해커톤 현장')
})

test('the archive fits a phone without sideways scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockOptionalApis(page)
  await page.route('**/api/cohorts', (route) => route.fulfill({ json: [
    { generation: '60', year: 2026, summary: '처음 대회에 나간 해 '.repeat(8), hasCover: false, members: 14, projects: 3, studyGroups: 2, events: 5, awards: 4 },
  ] }))
  await page.goto('/cohorts')
  await expect(page.getByRole('list', { name: '기수 목록' })).toBeVisible()
  await noHorizontalScroll(page)
})

test('the staff create a record in the operator panel', async ({ page }) => {
  await mockOptionalApis(page)
  await mockAdminApis(page)
  let created = null
  const managed = [record(4, { title: '미승인 기록', status: 'PENDING' })]
  await page.route('**/api/records/manage', (route) => route.fulfill({ json: managed }))
  await page.route('**/api/cohorts', (route) => route.fulfill({ json: [{ generation: '60', year: null, summary: null, hasCover: false, members: 3, projects: 0, studyGroups: 0, events: null, awards: 0 }] }))
  await page.route('**/api/records', async (route) => {
    if (route.request().method() !== 'POST') return route.fulfill({ json: OVERVIEW })
    created = route.request().postDataJSON()
    managed.push(record(10, { ...created, status: 'APPROVED' }))
    return route.fulfill({ json: record(10, { ...created, status: 'APPROVED' }) })
  })

  await page.goto('/admin?tab=club-records')
  await expect(page.getByRole('region', { name: '수상 기록 관리' })).toContainText('승인 대기 1건')
  await expect(page.getByRole('article')).toContainText('미승인 기록')
  await page.getByRole('button', { name: '기록 추가' }).click()
  const form = page.getByRole('form', { name: '수상 기록' })
  await form.getByLabel('대회·행사 이름').fill('ICPC 서울 리저널')
  await form.getByLabel('성적').fill('동상')
  await form.getByLabel('메달').selectOption('BRONZE')
  await form.getByRole('button', { name: '추가하기' }).click()
  await expect.poll(() => created?.title).toBe('ICPC 서울 리저널')
  expect(created.medal).toBe('BRONZE')
  await expect(page.getByRole('region', { name: '기수 아카이브 관리' })).toContainText('60기')
  await noHorizontalScroll(page)
})
