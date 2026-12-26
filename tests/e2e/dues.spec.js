import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { asMember, mockAdminApis, mockOptionalApis, signInHint as signInHintFor } from './visualSupport.js'

// 회비 현황. Every person, account and number below is made up.
const guide = { bankName: '국민은행', accountNumber: '000-00-0000', accountHolder: '테스트동아리', depositFormat: '학번 이름', reportNote: null, reportedAt: null }
const mine = [
  { periodId: 1, name: '2026 2학기', amount: 30000, dueDate: '2099-12-31', guideText: '현금 납부는 403호에서 받습니다.', status: 'UNPAID', paidOn: null, ...guide },
  { periodId: 2, name: '2026 1학기', amount: 30000, dueDate: '2026-06-30', guideText: null, status: 'PAID', paidOn: '2026-06-10', ...guide, accountNumber: null },
]
const period = { id: 1, name: '2026 2학기', amount: 30000, dueDate: '2026-12-31', guideText: '현금 납부는 403호', paid: 1, unpaid: 1, reported: 1, collected: 30000, exempt: 0, lastRemindedOn: null, ...guide }
const record = (studentId, name, status, memo = null, extra = {}) => ({ id: Number(studentId.slice(-2)), memberId: Number(studentId.slice(-2)), studentId, name, role: 'USER', status, paidOn: status === 'PAID' ? '2026-12-01' : null, memo, updatedAt: '2026-12-01T10:00:00', reportNote: null, reportedAt: null, confirmedByName: null, ...extra })
const detail = { period, records: [record('2024000001', '김하나', 'PAID', '현금', { confirmedByName: '회장' }), record('2024000002', '이둘', 'UNPAID'), record('2024000003', '박셋', 'REPORTED', null, { reportNote: '3시에 이체', reportedAt: '2026-12-08T15:00:00' })] }
const shot = async (page, name) => { if (process.env.DUES_SHOT_DIR) await page.screenshot({ path: `${process.env.DUES_SHOT_DIR}/${name}.png`, fullPage: true }) }

async function noSeriousViolations(page) {
  // The page fades in for 180 ms and its text is paler until then. Wait for every effect that ends; looping ones never do.
  await page.evaluate(() => Promise.all(document.getAnimations()
    .filter((animation) => animation.playState === 'running' && Number.isFinite(animation.effect?.getComputedTiming().endTime))
    .map((animation) => animation.finished.catch(() => {}))))
  // The page fades in: until that ends, the letters are paler than they will be.
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime)).map((a) => a.finished.catch(() => {}))))
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => v.id + ' ' + v.nodes.map((n) => n.html.slice(0, 90) + ' ' + n.any[0]?.message).join(' | '))).toEqual([])
}

test.describe('회비 현황', () => {
  test('member sees only own rows, copies the account, reports payment, fits 390px and has no serious a11y violations', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await page.setViewportSize({ width: 390, height: 800 })
    await mockOptionalApis(page)
    await asMember(page)
    await page.route('**/api/notifications**', (route) => route.fulfill({ status: 200, json: [] }))
    let rows = mine
    const reports = []
    await page.route('**/api/dues/me', (route) => route.fulfill({ json: rows }))
    await page.route('**/api/dues/me/1/report', (route) => {
      reports.push(route.request().postDataJSON())
      rows = [{ ...mine[0], status: 'REPORTED', reportNote: '3시에 이체', reportedAt: '2026-12-08T15:00:00' }, mine[1]]
      return route.fulfill({ json: rows[0] })
    })
    await page.goto('/dues')
    await expect(page.getByRole('heading', { level: 1, name: '회비 현황' })).toBeVisible()
    await expect(page.getByRole('article', { name: '2026 2학기 회비' }).getByText('2026 2학기')).toBeVisible()
    await expect(page.getByRole('article', { name: '2026 2학기 회비' }).getByText('30,000원')).toBeVisible()
    await expect(page.getByText(/^D-\d+$/)).toBeVisible()
    await expect(page.getByText('국민은행')).toBeVisible()
    await expect(page.getByText('테스트동아리')).toBeVisible()
    await expect(page.getByText('현금 납부는 403호에서 받습니다.')).toBeVisible()
    await expect(page.getByText('납부일 2026-06-10')).toBeVisible()
    await expect(page.getByText('김하나')).toHaveCount(0)
    await page.getByRole('button', { name: '계좌번호 복사' }).click()
    await expect(page.getByText('계좌번호를 복사했습니다.')).toBeVisible()
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('000-00-0000')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await shot(page, 'member-390')
    await noSeriousViolations(page)
    await page.getByRole('button', { name: '입금했어요' }).click()
    await page.getByLabel('운영진에게 남길 말 (선택)').fill('3시에 이체')
    await page.getByRole('button', { name: '입금했어요, 확인 요청' }).click()
    await expect.poll(() => reports).toEqual([{ note: '3시에 이체' }])
    await expect(page.getByText('입금 신고를 남겼습니다', { exact: false }).first()).toBeVisible()
    await expect(page.getByText('남긴 말: 3시에 이체')).toBeVisible()
    await expect(page.getByRole('button', { name: '입금했어요' })).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  })

  test('every outstanding period has its own guide and report button, newest expanded first', async ({ page }) => {
    await mockOptionalApis(page)
    await asMember(page)
    await page.route('**/api/notifications**', (route) => route.fulfill({ status: 200, json: [] }))
    const older = { ...mine[1], periodId: 3, name: '2025 2학기', status: 'UNPAID', paidOn: null, dueDate: '2025-12-31', accountNumber: '999-99-9999', bankName: '신한은행' }
    await page.route('**/api/dues/me', (route) => route.fulfill({ json: [mine[0], older, mine[1]] }))
    await page.goto('/dues')
    await expect(page.getByRole('article', { name: '2026 2학기 납부 안내' })).toBeVisible()
    await expect(page.getByText('999-99-9999')).toBeHidden()
    await page.getByText('2025 2학기', { exact: false }).first().click()
    await expect(page.getByText('999-99-9999')).toBeVisible()
    await expect(page.getByRole('button', { name: '입금했어요' })).toHaveCount(2)
  })

  test('desktop 1440 layout, empty and error states', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await mockOptionalApis(page)
    await asMember(page)
    await page.route('**/api/notifications**', (route) => route.fulfill({ status: 200, json: [] }))
    await page.route('**/api/dues/me', (route) => route.fulfill({ json: mine }))
    await page.goto('/dues')
    await expect(page.getByRole('article', { name: '2026 2학기 납부 안내' })).toBeVisible()
    await shot(page, 'member-1440')
    await page.unroute('**/api/dues/me')
    await page.route('**/api/dues/me', (route) => route.fulfill({ json: [] }))
    await page.reload()
    await expect(page.getByText('등록된 회비가 없습니다.')).toBeVisible()
    await page.unroute('**/api/dues/me')
    await page.route('**/api/dues/me', (route) => route.fulfill({ status: 500, json: { message: 'x' } }))
    await page.reload()
    await expect(page.getByRole('alert')).toContainText('회비 현황을 불러오지 못했습니다.')
  })

  async function openAdminDues(page, calls) {
    await mockAdminApis(page)
    await page.route('**/api/admin/dues/periods', (route) => route.fulfill({ json: [period] }))
    await page.route('**/api/admin/dues/periods/1', (route) => route.fulfill({ json: detail }))
    await page.route('**/api/admin/dues/periods/1/candidates', (route) => route.fulfill({ json: [] }))
    await page.route('**/api/admin/dues/periods/1/history', (route) => route.fulfill({ json: [] }))
    await page.route('**/api/admin/dues/periods/1/records', (route) => { calls.push(route.request().postDataJSON()); return route.fulfill({ json: detail }) })
    await page.route('**/api/admin/dues/periods/1/remind', (route) => { calls.push('remind'); return route.fulfill({ json: { sent: 1 } }) })
    page.on('dialog', (dialog) => dialog.accept())
    await page.goto('/admin?tab=dues')
    await expect(page.getByText('현금')).toBeVisible()
  }

  test('officer screen at 1440px: totals, search, filter, selection reset and one-click confirm of a report', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    const calls = []
    await openAdminDues(page, calls)
    await expect(page.getByLabel('납부 합계')).toContainText('60,000원')
    await shot(page, 'admin-1440')
    await page.getByLabel('이둘 선택').check()
    await page.getByLabel('납부 상태 필터').selectOption('REPORTED')
    await page.getByLabel('납부 상태 필터').selectOption('ALL')
    await expect(page.getByLabel('이둘 선택')).not.toBeChecked()
    await expect(page.getByRole('button', { name: '선택 0명 적용' })).toBeDisabled()
    await page.getByLabel('납부 상태 필터').selectOption('REPORTED')
    await expect(page.getByText('박셋')).toBeVisible()
    await expect(page.getByText('김하나')).toHaveCount(0)
    await page.getByRole('button', { name: '박셋 입금 확인' }).click()
    await expect.poll(() => calls.length).toBe(1)
    expect(calls[0]).toMatchObject({ recordIds: [3], status: 'PAID', expectedReportedAt: '2026-12-08T15:00:00' })
    await page.getByLabel('납부 상태 필터').selectOption('ALL')
    await page.getByLabel('회원 검색').fill('이둘')
    await expect(page.getByText('김하나')).toHaveCount(0)
    await expect(page.getByText('이둘', { exact: false }).first()).toBeVisible()
  })

  test('officer screen at 390px: bulk apply and remind without horizontal scroll', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 })
    const calls = []
    await openAdminDues(page, calls)
    await page.getByLabel('이둘 선택').check()
    await page.getByRole('button', { name: '선택 1명 적용' }).click()
    await page.locator('.coms-confirm-card').getByRole('button', { name: '적용' }).click()
    await expect.poll(() => calls.length).toBe(1)
    expect(calls[0]).toMatchObject({ recordIds: [2], status: 'PAID', clearMemo: false })
    await expect(page.getByText('메모를 적으면 선택한 모든 회원의 기존 메모를 덮어씁니다')).toBeVisible()
    await page.getByRole('button', { name: '미납자 알림 보내기' }).click()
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
    await expect(page.getByText('첫째 계정 회비').first()).toBeVisible()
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
    await expect(page.getByText('둘째 계정 회비').first()).toBeVisible()
    await expect(page.getByText('첫째 계정 회비')).toHaveCount(0)
  })
})
