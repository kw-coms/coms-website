import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { asMember, mockAdminApis, mockOptionalApis } from './visualSupport.js'

// /monthly-calendar: the month grid with its day panel, today preselected, dense days, keyboard use, 390px. Dates are fixed to
// Tuesday 2026-12-15 so "today" and the month layout never change under the test.
// Set SHOT_DIR (and SHOT_PREFIX) to also write screenshots, for design review.

const sched = (id, title, eventDate, extra = {}) => ({ id, kind: 'SCHEDULE', title, eventDate, endDate: null, startTime: '', endTime: '', ...extra })
const busy = [
  sched(1, '종강총회', '2026-12-23', { startTime: '18:00', endTime: '21:00' }),
  sched(2, '해커톤 발표', '2026-12-15', { startTime: '14:00', endTime: '17:00' }),
  sched(3, '모집 마감', '2026-12-15', { startTime: '23:59' }),
  sched(4, '스터디 중간 점검', '2026-12-15', { startTime: '19:00', endTime: '20:00' }),
  sched(5, '오전 스터디', '2026-12-15', { startTime: '09:30', endTime: '11:00', description: '알고리즘 3주차 문제를 같이 풉니다.', categoryName: '스터디' }),
  sched(6, '동계 MT', '2026-12-18', { endDate: '2026-12-20' }),
  sched(7, '알고리즘 모의고사', '2026-12-09', { startTime: '18:00', endTime: '20:00' }),
  sched(8, '운영진 회의', '2026-12-04', { startTime: '20:00' }),
  sched(9, '신입 환영회', '2026-12-30', { startTime: '18:30' }),
  sched(10, '연말 결산', '2026-12-31', { startTime: '19:00' }),
]
const weekly = ['2026-12-02', '2026-12-09', '2026-12-16', '2026-12-23', '2026-12-30'].map((date) => ({
  recurringScheduleId: 1, date, title: '정기 회의', startTime: '18:00', endTime: '19:30', canceled: date === '2026-12-23', exceptionId: null,
}))

// Phones open on the list (calendar-list.spec.js); the tests below are about the grid, so they choose it.
const chooseGrid = (page) => page.addInitScript(() => localStorage.setItem('coms:calendar:view', 'grid'))

async function open(page, items, occurrences) {
  await chooseGrid(page)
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

// On desktop the panel is exactly as tall as the grid board: same top, same bottom.
async function expectPanelLevelWithBoard(page) {
  const [board, panel] = await Promise.all([page.locator('.cal-board').boundingBox(), page.locator('.cal-panel').boundingBox()])
  expect(Math.abs(panel.y - board.y)).toBeLessThanOrEqual(1)
  expect(Math.abs(panel.y + panel.height - (board.y + board.height))).toBeLessThanOrEqual(1)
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
      await expect(page.getByRole('heading', { level: 1, name: '월별 일정', exact: true })).toBeVisible()
      await expect(page.getByText('해커톤 발표').first()).toBeAttached()
      await shot(page, `${device}-${theme}-busy`)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
      await page.getByRole('button', { name: '23일 일정 보기' }).click()
      await expect(page.getByTestId('calendar-agenda')).toContainText('종강총회')
      if (device === 'desktop') await expectPanelLevelWithBoard(page)
      await shot(page, `${device}-${theme}-busy-selected`)
      if (device === 'mobile' && process.env.SHOT_DIR) {
        await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0) })
        await page.screenshot({ path: `${process.env.SHOT_DIR}/${process.env.SHOT_PREFIX || 'shot'}-mobile-${theme}-expanded.png` })
      }
      await page.unroute('**/api/club-activities')
      await page.unroute('**/api/club-activities/schedule**')
      await page.route('**/api/club-activities', (route) => route.fulfill({ json: [] }))
      await page.route('**/api/club-activities/schedule**', (route) => route.fulfill({ json: [] }))
      await page.reload()
      await expect(page.getByText('이 날은 일정이 없어요')).toBeVisible()
      await expect(page.getByText('일정 없음')).toHaveCount(0)
      if (device === 'desktop') await expectPanelLevelWithBoard(page)
      await shot(page, `${device}-${theme}-empty`)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
    })
  }
}

test('today is preselected and the panel lists its day: times, one subtitle line, 진행 중', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page, busy, weekly)
  const today = page.getByRole('button', { name: '15일 일정 보기' })
  await expect(today).toHaveAttribute('aria-current', 'date')
  await expect(today).toHaveAttribute('aria-pressed', 'true')
  const panel = page.getByTestId('calendar-agenda')
  await expect(panel.locator('.cal-panel-day')).toHaveText('15')
  await expect(panel.locator('.cal-panel-meta')).toHaveText('화요일 · 일정 4개')
  const day = panel.locator('.cal-panel-days > .cal-rows')
  await expect(day.locator('.cal-row')).toHaveCount(4)
  const first = day.locator('.cal-row').first()
  await expect(first).toContainText('09:30')
  await expect(first).toContainText('11:00')
  await expect(first).toContainText('오전 스터디')
  await expect(first).toContainText('진행 중')
  await expect(first.locator('.cal-row-sub')).toHaveText('스터디')
  await expect(first.locator('.cal-row-desc')).toHaveText('알고리즘 3주차 문제를 같이 풉니다.')
  await expect(day.locator('.cal-row').last()).toContainText('23:59')
  await expect(day.locator('.cal-row').last()).toContainText('마감')
  // Below the day: what is left this month.
  const left = panel.getByRole('region', { name: '이번 달 남은 일정' })
  await expect(left).toContainText('동계 MT')
  await expect(panel).not.toContainText('날짜 일정')
  await expect(page.locator('.calendar-month-summary, .club-calendar-mobile-agenda')).toHaveCount(0)
})

test('arrow keys move between days, Enter picks a day, and an empty day points at the next event', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page, busy, weekly)
  await page.getByRole('button', { name: '15일 일정 보기' }).focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('button', { name: '17일 일정 보기' })).toBeFocused()
  await page.keyboard.press('Enter')
  const panel = page.getByTestId('calendar-agenda')
  await expect(panel).toContainText('이 날은 일정이 없어요')
  await expect(panel).toContainText('다음 일정: 12월 18일 동계 MT')
  await expect(panel.getByRole('region', { name: '이번 달 남은 일정' })).toContainText('종강총회')
  await panel.getByRole('button', { name: /다음 일정/ }).click()
  await expect(panel.locator('.cal-panel-day')).toHaveText('18')
  const day = panel.locator('.cal-panel-days > .cal-rows')
  await expect(day.locator('.cal-row')).toContainText('동계 MT')
  await expect(day.locator('.cal-row-sub')).toContainText('12월 18일')
  await page.waitForTimeout(250) // the 120ms panel fade must be over, axe reads blended colours
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(results.violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => `${v.id}:${v.nodes.map((n) => n.html.slice(0, 90)).join(' | ')}`)).toEqual([])
})

test('a canceled recurring meeting is struck through, and on a phone the day opens under its week', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, busy, weekly)
  await page.getByRole('button', { name: '23일 일정 보기' }).click()
  const panel = page.getByTestId('calendar-agenda')
  const canceled = panel.locator('.cal-row-canceled')
  await expect(canceled).toContainText('정기 회의')
  await expect(canceled).toContainText('매주 수')
  await expect(canceled).toContainText('취소됨')
  expect(await canceled.locator('strong').last().evaluate((el) => getComputedStyle(el).textDecorationLine)).toBe('line-through')
  // The day opens right under its week (Dec 21-27), not at the bottom of the page.
  const [cell23, panelBox, row5] = await Promise.all([
    page.getByRole('button', { name: '23일 일정 보기' }).boundingBox(),
    panel.boundingBox(),
    page.getByRole('button', { name: '28일 일정 보기' }).boundingBox(),
  ])
  expect(panelBox.y).toBeGreaterThanOrEqual(cell23.y + cell23.height - 1)
  expect(panelBox.y + panelBox.height).toBeLessThanOrEqual(row5.y + 1)
  await expect(page.getByTestId('calendar-agenda')).toHaveCount(1)
  const cell = await page.locator('.cal-day').nth(10).boundingBox()
  expect(Math.abs(cell.width - cell.height)).toBeLessThanOrEqual(1)
})

test('dark mode: no colour-contrast violations with today, a selected day and the panel', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(() => localStorage.setItem('kwcoms-theme-mode:v2', 'dark'))
  await open(page, busy, weekly)
  await page.getByRole('button', { name: '18일 일정 보기' }).click()
  await page.mouse.move(0, 0)
  await page.waitForTimeout(250) // the 120ms panel fade must be over, axe reads blended colours
  const results = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze()
  expect(results.violations.map((v) => `${v.id}:${v.nodes.map((n) => n.html.slice(0, 90)).join(' | ')}`)).toEqual([])
})

for (const theme of ['light', 'dark']) {
  test(`home scenes (${theme}): the compact calendar is the grid alone, with no panel and no overflow`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.addInitScript((mode) => { localStorage.setItem('kwcoms-theme-mode:v2', mode); localStorage.setItem('kwcoms-home-layout:v1', 'scenes') }, theme)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.clock.setFixedTime(new Date('2026-12-15T10:00:00+09:00'))
    await mockAdminApis(page)
    await page.unroute('**/api/club-activities/schedule**')
    await page.route('**/api/club-activities', (route) => route.fulfill({ json: busy }))
    await page.route('**/api/club-activities/schedule**', (route) => route.fulfill({ json: weekly }))
    await page.addInitScript(() => window.sessionStorage.setItem('coms.intro.played:v1', '1'))
    await page.goto('/')
    const calendar = page.locator('.scene-members__calendar')
    await calendar.scrollIntoViewIfNeeded()
    await expect(calendar.locator('.cal-grid')).toBeVisible()
    await expect(calendar.locator('.cal-event').first()).toBeVisible()
    await expect(page.getByTestId('calendar-agenda')).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
    await calendar.locator('.cal-board').evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 90))
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${process.env.SHOT_PREFIX || 'shot'}-home-${theme}.png` })
  })
}

test('phone: the day opens under its week with an accent rule over its column and the toolbar fits two rows', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, busy, weekly)
  await page.getByRole('button', { name: '9일 일정 보기', exact: true }).click()
  const expand = page.getByTestId('calendar-agenda')
  await expect(expand.locator('.cal-panel-day')).toHaveText('9')
  await expect(expand.getByRole('region', { name: '이번 달 남은 일정' })).toHaveCount(0)
  await expect(page.locator('.cal-day-many .cal-day-count').first()).toHaveText('4')
  const [rule, nine] = await Promise.all([
    expand.evaluate((el) => { const r = getComputedStyle(el, '::before'); return { left: parseFloat(r.left), width: parseFloat(r.width) } }),
    page.getByRole('button', { name: '9일 일정 보기', exact: true }).boundingBox(),
  ])
  const box = await expand.boundingBox()
  expect(Math.abs(box.x + rule.left + rule.width / 2 - (nine.x + nine.width / 2))).toBeLessThanOrEqual(16)
  // With the month picker open its two boxes share a row; the export sits in 내 캘린더에 추가.
  await page.getByRole('button', { name: /^2026년 12월/ }).click()
  const controls = await page.locator('.club-calendar-controls > *').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)))
  expect(new Set(controls).size).toBe(1)
  await page.getByTestId('calendar-subscribe').locator('summary').click()
  await expect(page.getByRole('button', { name: '캘린더 내보내기 (.ics)' })).toContainText('내보내기')
})

test('a crowded day scrolls inside the panel, which stays level with the grid', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(() => localStorage.setItem('kwcoms-theme-mode:v2', 'dark'))
  const many = Array.from({ length: 8 }, (_, i) => sched(100 + i, `스터디 발표 ${i + 1}조`, '2026-12-10', { startTime: `${String(10 + i).padStart(2, '0')}:00`, endTime: `${String(11 + i).padStart(2, '0')}:00` }))
  await open(page, [...busy, ...many], weekly)
  await page.getByRole('button', { name: '10일 일정 보기' }).click()
  const panel = page.getByTestId('calendar-agenda')
  await expect(panel.locator('.cal-panel-meta')).toHaveText('목요일 · 일정 8개')
  await expect(panel.locator('.cal-panel-days > .cal-rows .cal-row')).toHaveCount(8)
  await expectPanelLevelWithBoard(page)
  const scroll = panel.locator('.cal-panel-scroll')
  expect(await scroll.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)
  await expect(panel.locator('.cal-panel-head')).toBeVisible()
  await page.waitForTimeout(250)
  await shot(page, 'desktop-dark-crowded')
})

test('today is picked on open, and a past day never lists past events as still to come', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page, busy, weekly)
  const panel = page.getByTestId('calendar-agenda')
  await expect(page.getByRole('button', { name: '15일 일정 보기' })).toHaveAttribute('aria-pressed', 'true')
  await expect(panel.locator('.cal-panel-day')).toHaveText('15')
  await page.getByRole('button', { name: '4일 일정 보기', exact: true }).click()
  await expect(panel.locator('.cal-panel-day')).toHaveText('4')
  const left = panel.getByRole('region', { name: '이번 달 남은 일정' })
  await expect(left).toContainText('해커톤 발표')
  await expect(left).toContainText('동계 MT')
  await expect(left).not.toContainText('알고리즘 모의고사')
})

test('the panel never says the day is empty while events load or after they fail to load', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.clock.setFixedTime(new Date('2026-12-15T10:00:00+09:00'))
  await mockOptionalApis(page)
  await asMember(page)
  let release
  const gate = new Promise((resolve) => { release = resolve })
  await page.route('**/api/club-activities', async (route) => {
    await gate
    await route.fulfill({ status: 500, json: { message: 'boom' } })
  })
  await page.route('**/api/club-activities/schedule**', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/club-activities/categories', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/permissions/me', (route) => route.fulfill({ json: { role: 'USER', permissions: [] } }))
  await page.addInitScript(() => window.sessionStorage.setItem('coms.intro.played:v1', '1'))
  await page.goto('/monthly-calendar')
  const panel = page.getByTestId('calendar-agenda')
  await expect(panel).toContainText('일정을 불러오는 중입니다.')
  await expect(panel).not.toContainText('이 날은 일정이 없어요')
  release()
  await expect(panel).toContainText('일정을 불러오지 못했습니다.')
  await expect(panel.getByRole('button', { name: '다시 불러오기' })).toBeVisible()
  await expect(panel).not.toContainText('이 날은 일정이 없어요')
})

test('a range that began last month and is still going is listed once: in the panel on today, under what is left on a later day', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page, [sched(20, '겨울 캠프', '2026-11-28', { endDate: '2026-12-20' })], [])
  const agenda = page.getByTestId('calendar-agenda')
  const left = agenda.getByRole('region', { name: '이번 달 남은 일정' })
  // Today (15th) is picked: the camp is on today's panel, so it is not listed again below.
  await expect(agenda.locator('.cal-row').filter({ hasText: '겨울 캠프' })).toHaveCount(1)
  await expect(left.locator('.cal-row').filter({ hasText: '겨울 캠프' })).toHaveCount(0)
  // A day after the camp ends: the camp is still left this month, listed once.
  await page.getByRole('button', { name: '25일 일정 보기', exact: true }).click()
  await expect(left.locator('.cal-row').filter({ hasText: '겨울 캠프' })).toHaveCount(1)
})

test('days with events say how many in an accessible description; the name stays the same', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page, busy, weekly)
  await expect(page.getByRole('button', { name: '15일 일정 보기', exact: true })).toHaveAccessibleDescription('일정 4개')
  await expect(page.getByRole('button', { name: '14일 일정 보기', exact: true })).toHaveAccessibleDescription('')
})

test('at 320px the nav row and controls do not overflow sideways', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 })
  await open(page, busy, weekly)
  await expect(page.getByRole('button', { name: '15일 일정 보기' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
})

test('home: a day click opens its schedule under the grid without leaving the page', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(() => localStorage.setItem('kwcoms-home-layout:v1', 'scenes'))
  await page.clock.setFixedTime(new Date('2026-12-15T10:00:00+09:00'))
  await mockAdminApis(page)
  await page.unroute('**/api/club-activities/schedule**')
  await page.route('**/api/club-activities', (route) => route.fulfill({ json: busy }))
  await page.route('**/api/club-activities/schedule**', (route) => route.fulfill({ json: weekly }))
  await page.addInitScript(() => window.sessionStorage.setItem('coms.intro.played:v1', '1'))
  await page.goto('/')
  const calendar = page.locator('.scene-members__calendar')
  await calendar.scrollIntoViewIfNeeded()
  const inline = page.getByTestId('calendar-inline-day')
  await expect(inline).toHaveCount(0)

  const day = calendar.getByRole('button', { name: '15일 일정 보기', exact: true })
  await day.click()
  await expect(page).toHaveURL(/\/$/)
  await expect(day).toHaveAttribute('aria-pressed', 'true')
  await expect(inline.locator('.cal-panel-meta')).toHaveText('12월 화요일 · 일정 4개')
  await expect(inline.getByText('해커톤 발표')).toBeVisible()
  await expect(inline.getByText('오전 스터디')).toBeVisible()
  await expect(inline.getByRole('button', { name: /수정|삭제|취소/ })).toHaveCount(0)
  await expect(inline.getByRole('link', { name: '달력에서 크게 보기' })).toHaveAttribute('href', '/monthly-calendar')
  await inline.evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().bottom + window.scrollY - window.innerHeight + 24))
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${process.env.SHOT_PREFIX || 'shot'}-home-inline-1440.png` })

  // A day without events says so; the same day again, or the close button, folds it away.
  await calendar.getByRole('button', { name: '16일 일정 보기', exact: true }).click()
  await expect(inline.getByText('정기 회의')).toBeVisible()
  await calendar.getByRole('button', { name: '17일 일정 보기', exact: true }).click()
  await expect(inline.getByText('이날은 일정이 없어요')).toBeVisible()
  await calendar.getByRole('button', { name: '17일 일정 보기', exact: true }).click()
  await expect(inline).toHaveCount(0)
  await calendar.getByRole('button', { name: '17일 일정 보기', exact: true }).click()
  await inline.getByRole('button', { name: '닫기' }).click()
  await expect(inline).toHaveCount(0)
  await expect(calendar.getByRole('button', { name: '17일 일정 보기', exact: true })).toBeFocused()

  // Moving to another month folds the panel; 오늘 brings the month back without opening a day.
  await calendar.getByRole('button', { name: '15일 일정 보기', exact: true }).click()
  await expect(inline).toBeVisible()
  await calendar.getByRole('button', { name: '이전 달' }).click()
  await expect(inline).toHaveCount(0)
  await calendar.getByRole('button', { name: '오늘' }).click()
  await expect(calendar.getByRole('button', { name: '15일 일정 보기', exact: true })).toBeVisible()
  await expect(inline).toHaveCount(0)
})

test('home: the keyboard selects a day and the phone layout has no overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => localStorage.setItem('kwcoms-home-layout:v1', 'scenes'))
  await page.clock.setFixedTime(new Date('2026-12-15T10:00:00+09:00'))
  await mockAdminApis(page)
  await page.unroute('**/api/club-activities/schedule**')
  await page.route('**/api/club-activities', (route) => route.fulfill({ json: busy }))
  await page.route('**/api/club-activities/schedule**', (route) => route.fulfill({ json: weekly }))
  await page.addInitScript(() => window.sessionStorage.setItem('coms.intro.played:v1', '1'))
  await page.goto('/')
  const calendar = page.locator('.scene-members__calendar')
  await calendar.scrollIntoViewIfNeeded()
  await calendar.getByRole('button', { name: '23일 일정 보기', exact: true }).focus()
  await page.keyboard.press('Enter')
  const inline = page.getByTestId('calendar-inline-day')
  await expect(inline.getByText('종강총회')).toBeVisible()
  await expect(inline.getByText('정기 회의')).toBeVisible()
  await page.keyboard.press('Space')
  await expect(inline).toHaveCount(0)
  await page.keyboard.press('Space')
  await expect(inline).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
  await inline.evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().bottom + window.scrollY - window.innerHeight + 24))
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${process.env.SHOT_PREFIX || 'shot'}-home-inline-390.png` })
})
