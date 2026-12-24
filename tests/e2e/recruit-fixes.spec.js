import { expect, test } from '@playwright/test'
import { mockActivityTimeline, mockAdminApis, mockOptionalApis } from './visualSupport.js'

const application = (overrides = {}) => ({
  id: 7, name: '김지원', studentId: '2026123000', department: '컴퓨터정보공학부',
  grade: '1학년', phone: '01012345678', email: 'apply@example.com',
  interests: '웹', motive: '함께 만들고 싶습니다.', expectation: '스터디',
  status: 'RECEIVED', adminNote: '', submittedAt: '2026-06-15T09:00:00',
  ...overrides,
})

test('recruit pages, activities and FAQ use the public recruit settings', async ({ page }) => {
  await mockOptionalApis(page)
  await mockActivityTimeline(page)
  await page.addInitScript(() => sessionStorage.setItem('coms.intro.played:v1', '1'))
  await page.route('**/api/site-settings', (route) => route.fulfill({ json: {
    recruitCohort: '61기', recruitmentStatus: '접수 준비 중', recruitmentPeriod: '다음 모집 일정은 공식 채널에서 안내합니다.',
    recruitFee: '3만원', recruitRoom: '복지관 405호', recruitHeadline: '61기 모집 안내',
  } }))

  await page.goto('/')
  await expect(page.locator('#recruit')).toContainText('61기 접수 준비 중')
  await expect(page.locator('#recruit')).toContainText('다음 모집 일정은 공식 채널에서 안내합니다.')
  for (const path of ['/recruit', '/recruit-notice']) {
    await page.goto(path)
    const facts = page.getByTestId('recruit-facts')
    await expect(facts.getByRole('heading')).toHaveText('61기 모집 안내')
    await expect(facts.locator('dd')).toContainText(['61기 접수 준비 중', '다음 모집 일정은 공식 채널에서 안내합니다.', '코딩이 처음', '3만원', '복지관 405호'])
    await expect(facts).not.toContainText('마감 없음')
  }
  await page.goto('/recruit-notice')
  await expect(page.locator('.apple-board-hero')).toContainText('접수 준비 중')
  await expect(page.getByText('다음 모집 일정은 공식 채널에서 안내합니다.', { exact: true })).toHaveCount(1)
  await expect(page.getByRole('heading', { name: '모집 일정' })).toHaveCount(0)
  await page.goto('/activities')
  const aside = page.getByRole('complementary', { name: '61기 모집 안내' })
  await expect(aside).toContainText('접수 준비 중')
  await expect(aside).toContainText('다음 모집 일정은 공식 채널에서 안내합니다.')
  await expect(aside).toContainText('회비는 3만원, 동아리방은 복지관 405호')
  await page.getByRole('button', { name: '질문하기' }).click()
  await page.getByRole('button', { name: '회비와 동아리방이 궁금해요' }).click()
  await expect(page.getByRole('dialog')).toContainText('회비는 3만원, 동아리방은 복지관 405호')
})

test('missing recruit settings show neutral guidance on every public entry', async ({ page }) => {
  await mockOptionalApis(page)
  await page.route('**/api/site-settings', route => route.fulfill({ json: {} }))

  for (const path of ['/', '/recruit', '/recruit-notice', '/activities']) {
    await page.goto(path)
    const recruit = path === '/' ? page.locator('#recruit') : path === '/activities' ? page.locator('.act-recruit') : page.getByTestId('recruit-facts')
    await expect(recruit).toContainText('모집 안내')
    await expect(recruit).toContainText('상세 일정은 COM\'s 공식 채널과 학내 공지를 통해 안내됩니다.')
    await expect(recruit).not.toContainText('상시 모집')
    await expect(recruit).not.toContainText('마감 없음')
  }
})

test('the admin recruitment preview reflects the public status and custom title', async ({ page }) => {
  await mockAdminApis(page)
  await page.route('**/api/admin/site-settings', route => route.fulfill({ json: {
    recruitCohort: '61기', recruitmentStatus: '접수 준비 중', recruitmentPeriod: '12월 10일 공개',
    recruitHeadline: '지금 60기 상시 모집 중',
  } }))
  await page.goto('/admin?tab=site-settings')

  const form = page.locator('form').filter({ hasText: '게시 전 미리보기' })
  await expect(form).toContainText('61기 접수 준비 중')
  await expect(form).toContainText('12월 10일 공개')
  await expect(form.getByText('지금 60기 상시 모집 중', { exact: false })).toHaveCount(0)
  await form.getByLabel('모집 제목').fill('61기 겨울 신입 모집')
  await expect(form).toContainText('61기 겨울 신입 모집')
})

for (const succeeds of [true, false]) {
  test(`a delayed ${succeeds ? 'successful' : 'failed'} status save preserves a memo still being typed`, async ({ page }) => {
    await mockAdminApis(page)
    let saved = application()
    let release
    const pending = new Promise((resolve) => { release = resolve })
    const payloads = []
    await page.route('**/api/admin/recruit-applications', (route) => route.fulfill({ json: [saved] }))
    await page.route('**/api/admin/recruit-applications/7/status', async (route) => {
      const payload = route.request().postDataJSON()
      payloads.push(payload)
      if (payloads.length === 1) {
        await pending
        if (!succeeds) return route.fulfill({ status: 500, json: { message: '상태 저장 실패' } })
      }
      saved = { ...saved, ...payload }
      await route.fulfill({ json: saved })
    })
    await page.goto('/admin?tab=recruit')
    await page.getByLabel('김지원 지원 상태').selectOption('REVIEWING')
    await expect.poll(() => payloads.length).toBe(1)
    const memo = page.getByLabel('김지원 운영 메모')
    await memo.fill('아직 입력 중인 메모')
    release()
    await expect(page.getByRole('status', { name: '김지원 저장 상태' })).toContainText(succeeds ? '저장됨' : '저장하지 못했습니다')
    await expect(memo).toBeFocused()
    await expect(memo).toHaveValue('아직 입력 중인 메모')
    await memo.blur()
    await expect.poll(() => payloads.length).toBe(2)
    expect(payloads[1]).toEqual({ status: succeeds ? 'REVIEWING' : 'RECEIVED', adminNote: '아직 입력 중인 메모' })
    await expect(page.getByRole('status', { name: '김지원 저장 상태' })).toContainText('저장됨')
  })
}

test('a queued memo save does not hide a failed status change', async ({ page }) => {
  await mockAdminApis(page)
  let saved = application()
  let release
  const pending = new Promise((resolve) => { release = resolve })
  const payloads = []
  await page.route('**/api/admin/recruit-applications', (route) => route.fulfill({ json: [saved] }))
  await page.route('**/api/admin/recruit-applications/7/status', async (route) => {
    const payload = route.request().postDataJSON()
    payloads.push(payload)
    if (payloads.length === 1) {
      await pending
      return route.fulfill({ status: 500, json: { message: '상태 저장 실패' } })
    }
    saved = { ...saved, ...payload }
    await route.fulfill({ json: saved })
  })
  await page.goto('/admin?tab=recruit')
  await page.getByLabel('김지원 지원 상태').selectOption('REVIEWING')
  await expect.poll(() => payloads.length).toBe(1)
  await page.getByLabel('김지원 운영 메모').fill('이어 저장한 메모')
  await page.getByLabel('김지원 운영 메모').blur()
  release()
  await expect.poll(() => payloads.length).toBe(2)
  const state = page.getByRole('status', { name: '김지원 저장 상태' })
  await expect(state).toContainText('저장하지 못했습니다')
  await expect(state).toContainText('서버 오류가 발생했습니다')
  await expect(page.getByLabel('김지원 지원 상태')).toHaveValue('RECEIVED')
  await expect(page.getByLabel('김지원 운영 메모')).toHaveValue('이어 저장한 메모')
})

test('reverting a memo while its save is pending stores the reverted value', async ({ page }) => {
  await mockAdminApis(page)
  let saved = application({ adminNote: 'a' })
  let release
  const pending = new Promise((resolve) => { release = resolve })
  const payloads = []
  await page.route('**/api/admin/recruit-applications', (route) => route.fulfill({ json: [saved] }))
  await page.route('**/api/admin/recruit-applications/7/status', async (route) => {
    const payload = route.request().postDataJSON()
    payloads.push(payload)
    if (payloads.length === 1) await pending
    saved = { ...saved, ...payload }
    await route.fulfill({ json: saved })
  })
  await page.goto('/admin?tab=recruit')
  const memo = page.getByLabel('김지원 운영 메모')
  await memo.fill('b')
  await memo.blur()
  await expect.poll(() => payloads.length).toBe(1)
  await memo.fill('a')
  await memo.blur()
  release()
  await expect.poll(() => payloads.length).toBe(2)
  await expect(page.getByRole('status', { name: '김지원 저장 상태' })).toContainText('저장됨')
  expect(saved.adminNote).toBe('a')
  await page.reload()
  await expect(page.getByLabel('김지원 운영 메모')).toHaveValue('a')
})

test('status change and memo blur save in order without losing either field', async ({ page }) => {
  await mockAdminApis(page)
  let saved = application()
  let releaseFirst
  const firstBlocked = new Promise((resolve) => { releaseFirst = resolve })
  const payloads = []
  await page.route('**/api/admin/recruit-applications', (route) => route.fulfill({ json: [saved] }))
  await page.route('**/api/admin/recruit-applications/7/status', async (route) => {
    const payload = route.request().postDataJSON()
    payloads.push(payload)
    if (payloads.length === 1) await firstBlocked
    saved = { ...saved, ...payload }
    await route.fulfill({ json: saved })
  })

  await page.goto('/admin?tab=recruit')
  await page.getByLabel('김지원 지원 상태').selectOption('REVIEWING')
  await expect.poll(() => payloads.length).toBe(1)
  await page.getByLabel('김지원 운영 메모').fill('면담 일정 조율 중')
  await page.getByLabel('김지원 운영 메모').blur()
  await page.waitForTimeout(150)
  expect(payloads).toHaveLength(1)
  releaseFirst()
  await expect.poll(() => payloads.length).toBe(2)
  expect(payloads).toEqual([
    { status: 'REVIEWING', adminNote: '' },
    { status: 'REVIEWING', adminNote: '면담 일정 조율 중' },
  ])
  await expect(page.getByRole('status', { name: '김지원 저장 상태' })).toContainText('저장됨')
  await expect(page.getByLabel('김지원 지원 상태')).toHaveValue('REVIEWING')
  await expect(page.getByLabel('김지원 운영 메모')).toHaveValue('면담 일정 조율 중')
})

test('reject confirms deletion and cancel leaves the application untouched', async ({ page }) => {
  await mockAdminApis(page)
  const payloads = []
  await page.route('**/api/admin/recruit-applications', (route) => route.fulfill({ json: [application()] }))
  await page.route('**/api/admin/recruit-applications/7/status', (route) => {
    payloads.push(route.request().postDataJSON())
    return route.fulfill({ json: application({ status: 'REJECTED' }) })
  })

  await page.goto('/admin?tab=recruit')
  await page.getByLabel('김지원 지원 상태').selectOption('REJECTED')
  await expect(page.locator('.coms-confirm-message')).toContainText('지원서는 삭제됩니다')
  await page.locator('.coms-confirm-card').getByRole('button', { name: /취소|아니/ }).click()
  expect(payloads).toHaveLength(0)
  await expect(page.getByLabel('김지원 지원 상태')).toHaveValue('RECEIVED')
})

test('CSV export treats a formula after leading spaces as text', async ({ page }) => {
  await mockAdminApis(page)
  await page.route('**/api/admin/recruit-applications', (route) => route.fulfill({ json: [application({ motive: '  =1+1' })] }))
  await page.goto('/admin?tab=recruit')
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: 'CSV 내보내기' }).click()
  const download = await downloading
  const chunks = []
  for await (const chunk of await download.createReadStream()) chunks.push(chunk)
  expect(Buffer.concat(chunks).toString('utf8')).toContain('"\'  =1+1"')
})

test('undo restores only the most recent memo edit', async ({ page }) => {
  await mockAdminApis(page)
  let saved = application()
  const payloads = []
  await page.route('**/api/admin/recruit-applications', (route) => route.fulfill({ json: [saved] }))
  await page.route('**/api/admin/recruit-applications/7/status', (route) => {
    const payload = route.request().postDataJSON()
    payloads.push(payload)
    saved = { ...saved, ...payload }
    return route.fulfill({ json: saved })
  })

  await page.goto('/admin?tab=recruit')
  await page.getByLabel('김지원 지원 상태').selectOption('REVIEWING')
  await expect(page.getByRole('status', { name: '김지원 저장 상태' })).toContainText('저장됨')
  await page.getByLabel('김지원 운영 메모').fill('면담 예약')
  await page.getByLabel('김지원 운영 메모').blur()
  const state = page.getByRole('status', { name: '김지원 저장 상태' })
  await expect.poll(() => payloads.length).toBe(2)
  await expect(state).toContainText('저장됨')
  await state.getByRole('button', { name: '되돌리기' }).click()
  await expect.poll(() => payloads.length).toBe(3)
  expect(payloads[2]).toEqual({ status: 'REVIEWING', adminNote: '' })
  await expect(page.getByLabel('김지원 지원 상태')).toHaveValue('REVIEWING')
  await expect(page.getByLabel('김지원 운영 메모')).toHaveValue('')
})
