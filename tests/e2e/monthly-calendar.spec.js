import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { asMember, mockOptionalApis } from './visualSupport.js'

// /monthly-calendar: the month grid, today, dense days, keyboard use, 390px. Dates are fixed to
// Tuesday 2026-12-15 so "today" and the month layout never change under the test.
// Set SHOT_DIR (and SHOT_PREFIX) to also write screenshots, for design review.

const sched = (id, title, eventDate, extra = {}) => ({ id, kind: 'SCHEDULE', title, eventDate, endDate: null, startTime: '', endTime: '', ...extra })
const busy = [
  sched(1, '종강총회', '2026-12-23', { startTime: '18:00', endTime: '21:00' }),
  sched(2, '해커톤 발표', '2026-12-15', { startTime: '14:00', endTime: '17:00' }),
  sched(3, '모집 마감', '2026-12-15', { startTime: '23:59' }),
  sched(4, '스터디 중간 점검', '2026-12-15', { startTime: '19:00', endTime: '20:00' }),
  sched(5, '프로젝트 데모', '2026-12-15', { startTime: '16:00' }),
  sched(6, '동계 MT', '2026-12-18', { endDate: '2026-12-20' }),
  sched(7, '알고리즘 모의고사', '2026-12-09', { startTime: '18:00', endTime: '20:00' }),
  sched(8, '운영진 회의', '2026-12-04', { startTime: '20:00' }),
  sched(9, '신입 환영회', '2026-12-30', { startTime: '18:30' }),
  sched(10, '연말 결산', '2026-12-31', { startTime: '19:00' }),
]
const weekly = ['2026-12-02', '2026-12-09', '2026-12-16', '2026-12-23', '2026-12-30'].map((date) => ({
  recurringScheduleId: 1, date, title: '정기 회의', startTime: '18:00', endTime: '19:30', canceled: date === '2026-12-23', exceptionId: null,
}))

async function open(page, items, occurrences) {
  await page.clock.setFixedTime(new Date('2026-12-15T10:00:00+09:00'))
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/api/club-activities', (route) => route.fulfill({ json: items }))
  await page.route('**/api/club-activities/schedule**', (route) => route.fulfill({ json: occurrences }))
  await page.route('**/api/club-activities/categories', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/permissions/me', (route) => route.fulfill({ json: { role: 'USER', permissions: [] } }))
  await page.addInitScript(() => window.sessionStorage.setItem('coms.intro.played:v1', '1'))
  await page.goto('/monthly-calendar')
}

async function shot(page, name) {
  if (!process.env.SHOT_DIR) return
  await page.screenshot({ path: `${process.env.SHOT_DIR}/${process.env.SHOT_PREFIX || 'shot'}-${name}.png`, fullPage: true })
}

for (const [theme, label] of [['light', '라이트'], ['dark', '다크']]) {
  for (const [width, height, device] of [[1440, 900, 'desktop'], [390, 844, 'mobile']]) {
    test(`${label} ${device}: busy month and empty month`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.addInitScript((mode) => localStorage.setItem('kwcoms-theme-mode:v2', mode), theme)
      await open(page, busy, weekly)
      await expect(page.getByRole('heading', { level: 1, name: '동아리 일정 캘린더' })).toBeVisible()
      await expect(page.getByText('해커톤 발표').first()).toBeAttached()
      await shot(page, `${device}-${theme}-busy`)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
      if (device === 'desktop') await page.getByRole('button', { name: '15일 일정 보기' }).click()
      await shot(page, `${device}-${theme}-busy-selected`)
      await page.unroute('**/api/club-activities')
      await page.unroute('**/api/club-activities/schedule**')
      await page.route('**/api/club-activities', (route) => route.fulfill({ json: [] }))
      await page.route('**/api/club-activities/schedule**', (route) => route.fulfill({ json: [] }))
      await page.reload()
      await expect(page.getByText('등록된 일정이 없습니다')).toBeVisible()
      await shot(page, `${device}-${theme}-empty`)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
    })
  }
}

test('today is marked, days and events are reachable by keyboard, and nothing serious fails axe', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page, busy, weekly)
  const today = page.getByRole('button', { name: '15일 일정 보기' })
  await expect(today).toHaveAttribute('aria-current', 'date')
  await today.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: '선택한 날짜 닫기' })).toBeVisible()
  await expect(page.locator('.calendar-day-detail')).toContainText('해커톤 발표')
  await page.getByRole('button', { name: '해커톤 발표' }).first().focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: '해커톤 발표' }).first()).toHaveAttribute('aria-pressed', 'true')
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(results.violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => `${v.id}:${v.nodes.map((n) => n.html.slice(0, 90)).join(' | ')}`)).toEqual([])
})

test('dark mode: no colour-contrast violations with today, a selected day and a selected event', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(() => localStorage.setItem('kwcoms-theme-mode:v2', 'dark'))
  await open(page, busy, weekly)
  await page.getByRole('button', { name: '15일 일정 보기' }).click()
  await page.getByRole('button', { name: '해커톤 발표' }).first().click()
  await page.mouse.move(0, 0)
  const results = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze()
  expect(results.violations.map((v) => `${v.id}:${v.nodes.map((n) => n.html.slice(0, 90)).join(' | ')}`)).toEqual([])
})
