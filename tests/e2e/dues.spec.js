import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { asMember, mockAdminApis, mockOptionalApis, signInHint as signInHintFor } from './visualSupport.js'

// 회비 현황. Every person, account and number below is made up.
const mine = [
  { periodId: 1, name: '2026 2학기', amount: 30000, dueDate: '2026-12-31', guideText: '국민 000-00-0000\n예금주 동아리', status: 'UNPAID', paidOn: null },
  { periodId: 2, name: '2026 1학기', amount: 30000, dueDate: '2026-06-30', guideText: null, status: 'PAID', paidOn: '2026-06-10' },
]
const period = { id: 1, name: '2026 2학기', amount: 30000, dueDate: '2026-12-31', guideText: '국민 000-00', paid: 1, unpaid: 1, exempt: 0, lastRemindedOn: null }
const record = (studentId, name, status, memo = null) => ({ id: Number(studentId.slice(-2)), memberId: Number(studentId.slice(-2)), studentId, name, role: 'USER', status, paidOn: status === 'PAID' ? '2026-12-01' : null, memo, updatedAt: '2026-12-01T10:00:00' })
const detail = { period, records: [record('2024000001', '김하나', 'PAID', '현금'), record('2024000002', '이둘', 'UNPAID')] }

async function noSeriousViolations(page) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => v.id + ' ' + v.nodes.map((n) => n.html.slice(0, 90) + ' ' + n.any[0]?.message).join(' | '))).toEqual([])
}

test.describe('회비 현황', () => {
  test('member sees only own rows, fits 390px and has no serious a11y violations', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 })
    await mockOptionalApis(page)
    await asMember(page)
    await page.route('**/api/notifications**', (route) => route.fulfill({ status: 200, json: [] }))
    await page.route('**/api/dues/me', (route) => route.fulfill({ json: mine }))
    await page.goto('/dues')
    await expect(page.getByRole('heading', { level: 1, name: '회비 현황' })).toBeVisible()
    await expect(page.getByText('2026 2학기')).toBeVisible()
    await expect(page.getByText('미납', { exact: true })).toBeVisible()
    await expect(page.getByText('국민 000-00-0000')).toBeVisible()
    await expect(page.getByText('납부 (2026-06-10)')).toBeVisible()
    await expect(page.getByText('김하나')).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await noSeriousViolations(page)
  })

  test('officer screen: bulk apply, remind, no horizontal scroll at 390px', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 })
    await mockAdminApis(page)
    const calls = []
    await page.route('**/api/admin/dues/periods', (route) => route.fulfill({ json: [period] }))
    await page.route('**/api/admin/dues/periods/1', (route) => route.fulfill({ json: detail }))
    await page.route('**/api/admin/dues/periods/1/candidates', (route) => route.fulfill({ json: [] }))
    await page.route('**/api/admin/dues/periods/1/history', (route) => route.fulfill({ json: [] }))
    await page.route('**/api/admin/dues/periods/1/records', (route) => { calls.push(route.request().postDataJSON()); return route.fulfill({ json: detail }) })
    await page.route('**/api/admin/dues/periods/1/remind', (route) => { calls.push('remind'); return route.fulfill({ json: { sent: 1 } }) })
    page.on('dialog', (dialog) => dialog.accept())
    await page.goto('/admin?tab=dues')
    await expect(page.getByText('현금')).toBeVisible()
    await page.getByLabel('이둘 선택').check()
    await page.getByRole('button', { name: '선택 1명 적용' }).click()
    await expect.poll(() => calls.length).toBe(1)
    expect(calls[0]).toMatchObject({ recordIds: [2], status: 'PAID', clearMemo: false })
    await expect(page.getByText('메모를 적으면 선택한 모든 회원의 기존 메모를 덮어씁니다')).toBeVisible()
    await page.getByRole('button', { name: '미납자에게 알림' }).click()
    await expect.poll(() => calls).toContain('remind')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await noSeriousViolations(page)
  })
  test('another account in the same tab never sees the previous account dues', async ({ page }) => {
    await mockOptionalApis(page)
    await page.unroute('**/api/auth/me')
    await page.route('**/api/notifications**', (route) => route.fulfill({ status: 200, json: [] }))
    const accounts = {
      first: { user: { id: 5, studentId: '2023000002', name: '첫째', role: 'USER', emailVerified: true }, rows: [{ ...mine[0], name: '첫째 계정 회비' }] },
      second: { user: { id: 6, studentId: '2023000003', name: '둘째', role: 'USER', emailVerified: true }, rows: [{ ...mine[1], name: '둘째 계정 회비' }] },
    }
    let current = accounts.first
    await signInHintFor(page)
    await page.route('**/api/auth/me', (route) => route.fulfill({ json: current.user }))
    let release = () => {}
    let gate = Promise.resolve()
    await page.route('**/api/dues/me', async (route) => { await gate; return route.fulfill({ json: current.rows }) })
    await page.route('**/api/auth/login', (route) => { current = accounts.second; return route.fulfill({ json: accounts.second.user }) })
    await page.goto('/dues')
    await expect(page.getByText('첫째 계정 회비')).toBeVisible()
    // Sign in as someone else without leaving the app: client-side navigation to the login page, then back to /dues.
    await page.evaluate(() => { window.history.pushState({}, '', '/login'); window.dispatchEvent(new PopStateEvent('popstate')) })
    await page.getByLabel('학번 또는 이메일').fill('2023000003')
    await page.getByLabel('비밀번호', { exact: true }).fill('Passw0rd!x')
    await page.getByRole('button', { name: /^로그인$/ }).click()
    await expect(page).not.toHaveURL(/\/login/)
    gate = new Promise((resolve) => { release = resolve }) // hold the second account's answer: the first account's rows must not show meanwhile
    await page.evaluate(() => { window.history.pushState({}, '', '/dues'); window.dispatchEvent(new PopStateEvent('popstate')) })
    await expect(page.getByText('불러오는 중입니다.')).toBeVisible()
    await expect(page.getByText('첫째 계정 회비')).toHaveCount(0)
    release()
    await expect(page.getByText('둘째 계정 회비')).toBeVisible()
    await expect(page.getByText('첫째 계정 회비')).toHaveCount(0)
  })
})
