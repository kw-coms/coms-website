import { test, expect } from '@playwright/test'
import { mockAdminApis } from './visualSupport.js'

const attempts = [
  { id: 4, studentId: null, name: null, success: false, reason: 'identifier=20****', ipAddress: '203.0.113.9', createdAt: '2026-06-15T03:33:00' },
  { id: 3, studentId: '2021111111', name: '김가람', success: false, reason: 'bad_credentials', ipAddress: '203.0.113.9', createdAt: '2026-06-15T03:32:00' },
  { id: 2, studentId: '2020123456', name: '관리자', success: true, reason: null, ipAddress: '10.0.0.1', createdAt: '2026-06-15T03:31:00' },
]

async function mockLoginAudit(page, requests) {
  await page.route('**/api/admin/login-attempts/summary', (route) => route.fulfill({
    status: 200,
    json: {
      failuresLast24h: 2,
      topAccounts: [{ key: '2021111111', count: 1 }, { key: 'identifier=20****', count: 1 }],
      topIps: [{ key: '203.0.113.9', count: 2 }],
    },
  }))
  await page.route('**/api/admin/login-attempts?**', (route) => {
    const url = new URL(route.request().url())
    requests.push(Object.fromEntries(url.searchParams))
    const rows = url.searchParams.get('failuresOnly') === 'true' ? attempts.filter((a) => !a.success) : attempts
    return route.fulfill({ status: 200, headers: { 'X-Total-Count': String(rows.length) }, json: rows })
  })
}

test('admin login audit tab shows attempts, summary and failures-only filter', async ({ page }) => {
  await mockAdminApis(page)
  const requests = []
  await mockLoginAudit(page, requests)

  await page.goto('/admin')
  await page.getByRole('tab', { name: '로그인 기록' }).click()

  await expect(page.getByText('최근 24시간 실패')).toBeVisible()
  await expect(page.getByText('2건', { exact: true })).toBeVisible()
  // A failure for an unknown id reads the same in the summary as in the table, never as the raw "identifier=" key.
  const summary = page.getByLabel('최근 24시간 실패 요약')
  await expect(summary.getByText('없는 아이디 (20****)')).toBeVisible()
  await expect(summary.getByText(/identifier=/)).toHaveCount(0)
  const table = page.getByRole('table')
  await expect(table.getByText('성공')).toHaveCount(1)
  await expect(table.getByText('실패')).toHaveCount(2)
  await expect(table.getByText('비밀번호 불일치')).toBeVisible()
  await expect(table.getByText('없는 아이디 (20****)')).toBeVisible()

  await page.getByLabel('실패만 보기').check()
  await expect(table.getByText('성공')).toHaveCount(0)
  await expect.poll(() => requests.at(-1)?.failuresOnly).toBe('true')

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'CSV' }).click()
  await expect.poll(async () => (await download).suggestedFilename()).toMatch(/coms-login-attempts-\d{4}-\d{2}-\d{2}\.csv/)
})

test('admin login audit list survives a failing summary and the filter resets to page 1', async ({ page }) => {
  await mockAdminApis(page)
  const requests = []
  await mockLoginAudit(page, requests)
  await page.route('**/api/admin/login-attempts/summary', (route) => route.fulfill({ status: 500, json: { message: '요약 실패' } }))
  // Later routes win: report 120 rows so there is a second page to leave.
  await page.route('**/api/admin/login-attempts?**', (route) => {
    const url = new URL(route.request().url())
    requests.push(Object.fromEntries(url.searchParams))
    return route.fulfill({ status: 200, headers: { 'X-Total-Count': '120' }, json: attempts })
  })

  await page.goto('/admin?tab=login-audit')
  const table = page.getByRole('table')
  await expect(table.getByText('비밀번호 불일치')).toBeVisible()
  await expect(page.getByText('실패 요약을 불러오지 못했습니다.')).toBeVisible()
  await expect(page.getByText('최근 24시간 실패', { exact: true })).toHaveCount(0)
  expect(requests[0]).toMatchObject({ page: '0', size: '50', failuresOnly: 'false' })

  await page.getByRole('button', { name: '다음' }).click()
  await expect.poll(() => requests.at(-1)).toMatchObject({ page: '1', size: '50' })
  await page.getByLabel('실패만 보기').check()
  await expect.poll(() => requests.at(-1)).toMatchObject({ page: '0', size: '50', failuresOnly: 'true' })
})
test('admin login audit shows the empty state with CSV disabled', async ({ page }) => {
  await mockAdminApis(page)
  await mockLoginAudit(page, [])
  await page.route('**/api/admin/login-attempts?**', (route) => route.fulfill({ status: 200, headers: { 'X-Total-Count': '0' }, json: [] }))

  await page.goto('/admin?tab=login-audit')
  await expect(page.getByText('저장된 로그인 기록이 없습니다.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'CSV' })).toBeDisabled()
})
