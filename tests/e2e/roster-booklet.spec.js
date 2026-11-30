import { expect, test } from '@playwright/test'
import { autoDriveModals, mockAdminApis } from './visualSupport.js'

// 가상의 이름만 쓴다. 실제 명단은 저장소에 넣지 않는다.
const ROSTER = [
  { id: 3, studentId: '2020000003', name: '다다다', generation: 12, phone: '01000000003', email: 'c@example.test', department: '', officerHistory: '' },
  { id: 1, studentId: '2020000001', name: '가가가', generation: '12', phone: '', email: '', department: '', officerHistory: '' },
  { id: 2, studentId: '2020000002', name: '나나나', generation: 3, phone: '02-123-4567', email: 'b@example.test', department: '', officerHistory: '' },
]
const TERMS = [
  { id: 2, label: '2대', year: 2026, position: 1, note: '', officers: [
    { id: 21, role: 'PRESIDENT', name: '라라라', generation: null },
    { id: 22, role: 'PRESIDENT', name: '마마마', generation: null },
    { id: 23, role: 'VICE_PRESIDENT', name: '바바바', generation: null },
  ] },
  { id: 1, label: '1대', year: 2025, position: 0, note: '', officers: [{ id: 11, role: 'PRESIDENT', name: '사사사', generation: null }] },
]

async function openRoster(page, officersStatus = 200) {
  await mockAdminApis(page)
  await autoDriveModals(page)
  await page.addInitScript(() => { window.__prints = 0; window.print = () => { window.__prints += 1 } })
  await page.route('**/api/admin/eligible-members', (route) => route.fulfill({ json: ROSTER }))
  await page.route('**/api/club-officers', (route) => officersStatus === 200
    ? route.fulfill({ json: TERMS }) : route.fulfill({ status: officersStatus, json: { message: 'x' } }))
  await page.goto('/admin?tab=roster')
  await expect(page.getByRole('button', { name: '회지용 인쇄' })).toBeVisible()
}

test('booklet print prepares the two tables for the whole roster, not the searched rows', async ({ page }) => {
  await openRoster(page)
  await page.getByRole('searchbox', { name: '명부 검색' }).fill('나나나')
  await page.getByRole('button', { name: '회지용 인쇄' }).click()
  await expect.poll(() => page.evaluate(() => window.__prints)).toBe(1)
  expect(await page.evaluate(() => window.__modalPromptMessages[0])).toContain('명부 전체 3명')

  await page.emulateMedia({ media: 'print' })
  const booklet = page.getByTestId('roster-booklet')
  await expect(booklet).toBeVisible()
  await expect(page.locator('nav, header, footer').first()).toBeHidden()
  // Everything directly under body except the booklet is hidden, including the app's own portals.
  expect(await page.evaluate(() => [...document.body.children]
    .filter((el) => !el.classList.contains('coms-booklet') && !['SCRIPT', 'STYLE'].includes(el.tagName) && getComputedStyle(el).display !== 'none').length)).toBe(0)
  const presidents = booklet.getByRole('table', { name: '역대 회장단' })
  await expect(presidents.locator('tbody tr')).toHaveText(['2026라라라, 마마마바바바', '2025사사사'])
  const book = booklet.getByRole('table', { name: "COM's 주소록" })
  await expect(book.locator('tbody tr')).toHaveText([
    '나나나3b@example.test02-123-4567',
    '가가가12',
    '다다다12c@example.test010-0000-0003',
  ])
  expect(await booklet.evaluate((el) => getComputedStyle(el).color)).toBe('rgb(0, 0, 0)')

  // Once printing is over the tables are removed, so a later ordinary print of the page cannot include them.
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
  await expect(page.getByTestId('roster-booklet')).toHaveCount(0)
})

test('booklet print is refused with a message when the officers cannot be loaded', async ({ page }) => {
  await openRoster(page, 500)
  await page.getByRole('button', { name: '회지용 인쇄' }).click()
  await expect(page.getByText('역대 회장단을 불러오지 못해 인쇄하지 않았습니다')).toBeVisible()
  await expect(page.getByTestId('roster-booklet')).toHaveCount(0)
  expect(await page.evaluate(() => window.__prints)).toBe(0)
})

test('a full-size booklet paginates with the presidents and the directory on separate pages', async ({ page }, testInfo) => {
  const syllables = '가나다라마바사아자차카타파하'
  const roster = Array.from({ length: 520 }, (_, i) => ({
    id: i + 1, studentId: null, name: syllables[i % 14] + syllables[(i * 3) % 14] + syllables[(i * 5) % 14],
    generation: 1 + Math.floor(i / 9), phone: i % 4 ? '0100000' + String(1000 + i) : '', email: i % 3 ? `user${i}@example.test` : '',
    department: '', officerHistory: '',
  }))
  const terms = Array.from({ length: 40 }, (_, i) => ({
    id: i + 1, label: '', year: 2026 - i, position: i, note: '',
    officers: [{ id: i * 2 + 1, role: 'PRESIDENT', name: '회장' + i, generation: null }, { id: i * 2 + 2, role: 'VICE_PRESIDENT', name: '부회장' + i, generation: null }],
  }))
  await mockAdminApis(page)
  await autoDriveModals(page)
  await page.addInitScript(() => { window.__prints = 0; window.print = () => { window.__prints += 1 } })
  await page.route('**/api/admin/eligible-members', (route) => route.fulfill({ json: roster }))
  await page.route('**/api/club-officers', (route) => route.fulfill({ json: terms }))
  await page.goto('/admin?tab=roster')
  await page.getByRole('button', { name: '회지용 인쇄' }).click()
  await expect.poll(() => page.evaluate(() => window.__prints)).toBe(1)

  const pdf = await page.pdf({ path: testInfo.outputPath('booklet.pdf'), preferCSSPageSize: true })
  const pages = pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g)?.length ?? 0
  // 40 terms fit on two A4 pages and 520 members need about 15 more; site chrome leaking in would add pages.
  expect(pages).toBeGreaterThanOrEqual(14)
  expect(pages).toBeLessThanOrEqual(22)
})
