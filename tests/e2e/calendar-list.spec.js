import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { asMember, mockOptionalApis } from './visualSupport.js'

// /monthly-calendar: the list view, the switch to the grid, the fixed order club → school → contest,
// and the school calendar. Today is fixed to Thursday 2026-12-24.
const sched = (id, title, eventDate, extra = {}) => ({ id, kind: 'SCHEDULE', title, eventDate, endDate: null, startTime: '', endTime: '', ...extra })
const club = [
  sched(1, '지난 총회', '2026-12-10', { startTime: '18:00' }),
  sched(2, '종강 파티', '2026-12-24', { startTime: '18:00', endTime: '21:00' }),
  sched(3, '겨울 MT', '2026-12-26', { endDate: '2027-01-08' }),
  sched(4, '새해 첫 회의', '2027-01-05', { startTime: '19:00' }),
]
const school = [
  { title: '기말시험', startDate: '2026-12-15', endDate: '2026-12-21', url: 'https://www.kw.ac.kr/ko/life/bachelor_calendar.jsp' },
  { title: '동계 계절수업', startDate: '2026-12-22', endDate: '2027-01-14', url: 'https://www.kw.ac.kr/ko/life/bachelor_calendar.jsp' },
  { title: '성적 정정', startDate: '2026-12-28', endDate: '2026-12-29', url: '' },
]
// Several contests on every day of December.
const contests = Array.from({ length: 31 * 2 }, (_, i) => {
  const day = String((i % 31) + 1).padStart(2, '0')
  return { source: 'CODEFORCES', title: `Round ${i}`, startAt: `2026-12-${day}T11:00:00Z`, endAt: `2026-12-${day}T13:00:00Z`, url: `https://codeforces.com/contest/${i}`, category: 'ALGORITHM' }
})

async function open(page, { width = 390, height = 844, role = 'USER', items = club, schoolStatus = 200, stored = {} } = {}) {
  await page.setViewportSize({ width, height })
  await page.clock.setFixedTime(new Date('2026-12-24T10:00:00+09:00'))
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/api/club-activities', (route) => route.fulfill({ json: items }))
  await page.route('**/api/club-activities/schedule**', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/club-activities/categories', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/permissions/me', (route) => route.fulfill({ json: { role, permissions: role === 'ADMIN' ? ['activity.write'] : [] } }))
  await page.route('**/api/contests/external**', (route) => {
    const from = new URL(route.request().url()).searchParams.get('from')
    return route.fulfill({ json: from?.startsWith('2026-11-30') ? contests : [] })
  })
  await page.route('**/api/calendar/school**', (route) => {
    if (schoolStatus !== 200) return route.fulfill({ status: schoolStatus, json: { message: 'no' } })
    const query = new URL(route.request().url()).searchParams
    return route.fulfill({ json: school.filter((item) => item.startDate <= query.get('to') && item.endDate >= query.get('from')) })
  })
  await page.addInitScript((values) => {
    window.sessionStorage.setItem('coms.intro.played:v1', '1')
    if (window.sessionStorage.getItem('seeded')) return
    window.sessionStorage.setItem('seeded', '1')
    for (const [key, value] of Object.entries(values)) window.localStorage.setItem(key, value)
  }, stored)
  await page.goto('/monthly-calendar')
}

const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const day = (page, date) => page.locator(`.cal-list-day[data-date="${date}"]`)

test('a phone opens on the list, near the top, from today: no past days, a span once', async ({ page }) => {
  await open(page)
  const list = page.getByTestId('calendar-list')
  await expect(day(page, '2026-12-24')).toContainText('종강 파티')
  expect((await list.boundingBox()).y).toBeLessThan(300)
  expect(await overflow(page)).toBeLessThanOrEqual(0)
  await expect(page.locator('.cal-grid')).toHaveCount(0)
  await expect(list).not.toContainText('지난 총회')
  await expect(list).not.toContainText('기말시험')
  // Already going: under today. Long spans are listed once with their period.
  await expect(day(page, '2026-12-24')).toContainText('동계 계절수업')
  await expect(day(page, '2026-12-24')).toContainText('12월 22일 ~ 1월 14일')
  await expect(list.getByText('동계 계절수업')).toHaveCount(1)
  await expect(list.getByText('겨울 MT')).toHaveCount(1)
  // Contests are off until asked for.
  await expect(page.getByTestId('calendar-external-toggle')).toHaveAttribute('aria-pressed', 'false')
  await expect(list.getByRole('button', { name: /^대회 \d+건$/ })).toHaveCount(0)
  await expect(page.getByTestId('calendar-external-category')).toHaveCount(0)
  await expect(page.getByTestId('calendar-external-toggle')).toHaveText('대회62')
  // The title is the tab's name, with the one main button on its line.
  const title = await page.getByRole('heading', { level: 1, name: '월별 일정' }).boundingBox()
  const add = await page.getByTestId('calendar-subscribe').boundingBox()
  expect(Math.abs(title.y + title.height / 2 - (add.y + add.height / 2))).toBeLessThanOrEqual(8)
  // Headings a screen reader can jump between.
  await expect(list.getByRole('heading', { level: 3, name: /24\s*목요일\s*오늘/ })).toBeVisible()
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(results.violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => `${v.id}:${v.nodes.map((n) => n.html.slice(0, 90)).join(' | ')}`)).toEqual([])
})

test('contests turned on are folded per day, after the club and school rows', async ({ page }) => {
  await open(page)
  await page.getByTestId('calendar-external-toggle').click()
  const today = day(page, '2026-12-24')
  const fold = today.getByRole('button', { name: '대회 2건' })
  await expect(fold).toHaveAttribute('aria-expanded', 'false')
  await expect(today.locator('.cal-row-external')).toHaveCount(0)
  await fold.focus()
  await page.keyboard.press('Enter')
  await expect(fold).toHaveAttribute('aria-expanded', 'true')
  await expect(today.locator('.cal-row-external')).toHaveCount(2)
  const titles = await today.locator('.cal-row-title strong').allTextContents()
  expect(titles.slice(0, 2)).toEqual(['종강 파티', '동계 계절수업'])
  await expect(page.getByTestId('calendar-external-category')).toBeVisible()
  expect(await overflow(page)).toBeLessThanOrEqual(0)
})

test('on a contest-heavy day the grid keeps club events first and draws no contest bar', async ({ page }) => {
  const items = [sched(1, '세미나', '2026-12-28', { startTime: '18:00' }), sched(2, '뒤풀이', '2026-12-28', { startTime: '21:00' })]
  await open(page, { width: 1280, height: 900, items, stored: { 'coms:calendar:external-contests': 'on' } })
  const cell = page.locator('.cal-day').filter({ has: page.getByRole('button', { name: '28일 일정 보기', exact: true }) })
  await expect(cell.locator('.cal-event')).toHaveText(['세미나', '뒤풀이'])
  await expect(cell.locator('.cal-day-more')).toHaveText('+1')
  await expect(cell.locator('.cal-day-contests')).toHaveCount(0)
  // A day with room says how many, and only as a count.
  const free = page.locator('.cal-day').filter({ has: page.getByRole('button', { name: '3일 일정 보기', exact: true }) })
  await expect(free.locator('.cal-day-contests')).toHaveText('대회 2')
  await expect(free.locator('.cal-event')).toHaveCount(0)
})

test('school spans in the grid: a short one is a band, a long one marks its first and last day, across the year', async ({ page }) => {
  await open(page, { width: 1280, height: 900, items: [] })
  const events = (n) => page.locator('.cal-day').filter({ has: page.getByRole('button', { name: `${n}일 일정 보기`, exact: true }) }).locator('.cal-event')
  await expect(events(15)).toHaveText('기말시험')
  await expect(events(18)).toHaveClass(/cal-event-range-middle/)
  await expect(events(22)).toHaveText('동계 계절수업 시작')
  await expect(events(23)).toHaveCount(0)
  // The day panel has it on every day in between.
  await page.getByRole('button', { name: '23일 일정 보기' }).click()
  await expect(page.getByTestId('calendar-agenda').locator('.cal-panel-days')).toContainText('동계 계절수업')
  await page.getByRole('button', { name: '다음 달' }).click()
  await expect(events(14)).toHaveText('동계 계절수업 끝')
  await expect(events(13)).toHaveCount(0)
})

test('a server without the school endpoint: the calendar works and says nothing about it', async ({ page }) => {
  await open(page, { schoolStatus: 404 })
  await expect(day(page, '2026-12-24')).toContainText('종강 파티')
  await expect(page.getByTestId('calendar-list').getByRole('alert')).toHaveCount(0)
  await expect(page.locator('#monthly-calendar')).not.toContainText(/불러오지 못했|서버 오류/)
})

test('a failed school fetch says so, with a way to try again', async ({ page }) => {
  await open(page, { schoolStatus: 500 })
  await expect(day(page, '2026-12-24')).toContainText('종강 파티')
  await expect(page.locator('#monthly-calendar')).toContainText('학교 일정을 불러오지 못했')
})

test('switching keeps the date and the choice survives a reload', async ({ page }) => {
  await open(page, { width: 1280, height: 900 })
  await expect(page.locator('.cal-grid')).toBeVisible()
  await page.getByRole('button', { name: '26일 일정 보기', exact: true }).click()
  await page.getByRole('button', { name: '목록 보기' }).click()
  await expect(page.locator('.cal-list-day').first()).toHaveAttribute('data-date', '2026-12-26')
  await page.reload()
  await expect(day(page, '2026-12-24')).toBeVisible()
  await page.getByRole('button', { name: '달력 보기' }).click()
  await expect(page.getByRole('button', { name: '24일 일정 보기' })).toHaveAttribute('aria-pressed', 'true')
  await page.reload()
  await expect(page.locator('.cal-grid')).toBeVisible()
})

test('earlier events open above today and the next month follows, without moving the page', async ({ page }) => {
  await open(page)
  const list = page.getByTestId('calendar-list')
  await expect(day(page, '2026-12-24')).toBeVisible()
  const older = list.getByRole('button', { name: '지난 일정 보기' })
  const before = (await older.boundingBox()).y
  await older.click()
  await expect(day(page, '2026-12-10')).toContainText('지난 총회')
  await expect(day(page, '2026-12-15')).toContainText('기말시험')
  expect(Math.abs((await older.boundingBox()).y - before)).toBeLessThanOrEqual(1)
  // What is still going stays under today, not in the past as well.
  await expect(list.getByText('동계 계절수업')).toHaveCount(1)
  await older.click()
  await expect(list.getByRole('heading', { level: 2, name: '2026년 11월' })).toBeVisible()

  const next = list.getByRole('button', { name: '다음 달 보기' })
  await next.scrollIntoViewIfNeeded()
  await next.focus()
  await page.keyboard.press('Enter')
  await expect(list.getByRole('heading', { level: 2, name: '2027년 1월' })).toBeVisible()
  await expect(day(page, '2027-01-05')).toContainText('새해 첫 회의')
  await expect(list.getByText('겨울 MT')).toHaveCount(1)
})

test('scrolling to the end brings the following month', async ({ page }) => {
  await open(page)
  await expect(day(page, '2026-12-24')).toBeVisible()
  await page.mouse.wheel(0, 3000)
  await expect(page.getByRole('heading', { level: 2, name: '2027년 1월' })).toBeAttached()
})

test('an officer edits and deletes from the list, under the row', async ({ page }) => {
  await open(page, { role: 'ADMIN' })
  let deleted = false
  await page.route('**/api/club-activities/2', (route) => { deleted = route.request().method() === 'DELETE'; return route.fulfill({ status: 204 }) })
  const today = day(page, '2026-12-24')
  await expect(today.getByRole('button', { name: '날짜 일정 삭제' })).toHaveCount(0)
  await today.getByRole('button', { name: '종강 파티 관리' }).click()
  await today.getByRole('button', { name: '날짜 일정 수정 시작' }).click()
  await expect(today.getByLabel('일정 제목')).toHaveValue('종강 파티')
  await expect(page.locator('.calendar-admin-composer')).toHaveCount(1)
  expect(await overflow(page)).toBeLessThanOrEqual(0)
  await today.getByRole('button', { name: '날짜 일정 삭제' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /확인|삭제/ }).click()
  await expect.poll(() => deleted).toBe(true)
  await page.getByRole('button', { name: '일정 추가', exact: true }).click()
  await expect(page.locator('.calendar-admin-composer')).toHaveCount(1)
})

test('내 캘린더에 추가 holds the subscribe links and the .ics file with school days, without contests', async ({ page }) => {
  await open(page, { stored: { 'coms:calendar:external-contests': 'on' } })
  await expect(day(page, '2026-12-24')).toBeVisible()
  const box = page.getByTestId('calendar-subscribe')
  await box.locator('summary').click()
  await expect(box.getByRole('textbox', { name: '공개 일정 주소' })).toBeVisible()
  // A new address asks for school days; one without it (every address already subscribed to) has none.
  const address = box.getByRole('textbox', { name: '공개 일정 주소' })
  await expect(address).toHaveValue(/public\.ics\?school=1$/)
  await box.getByRole('checkbox', { name: '학교 일정' }).uncheck()
  await expect(address).toHaveValue(/public\.ics$/)
  const [download] = await Promise.all([page.waitForEvent('download'), box.getByRole('button', { name: '캘린더 내보내기 (.ics)' }).click()])
  const text = (await (await download.createReadStream()).toArray()).join('')
  expect(text).toContain('SUMMARY:동계 계절수업')
  expect(text).toContain('DTSTART;VALUE=DATE:20261222')
  expect(text).toContain('DTEND;VALUE=DATE:20270115')
  expect(text).not.toContain('Round ')
})

// The shared page standard: the first list day and the first grid row start within 400px, in every theme.
for (const theme of ['standard', 'retro', 'blueprint', 'terminal', 'folio', 'room403']) {
  test(`${theme}: the first day and the first grid row start near the top`, async ({ page }) => {
    await open(page, { stored: { 'kwcoms-appearance-theme:v1': theme } })
    const top = async (selector) => (await page.locator(selector).first().boundingBox()).y
    await expect(day(page, '2026-12-24')).toBeVisible()
    await expect.poll(() => top('.cal-list-day')).toBeLessThanOrEqual(400)
    // Month line and chip line: two lines even with contests on and the category box shown.
    await page.getByTestId('calendar-external-toggle').click()
    const rows = await page.locator('.cal-filters .cal-chip-button').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)))
    expect(rows).toHaveLength(4)
    expect(new Set(rows).size).toBe(1)
    expect(await overflow(page)).toBeLessThanOrEqual(0)
    const [tabs, title] = await Promise.all([page.getByRole('link', { name: '월별 일정' }).first().boundingBox(), page.getByRole('heading', { level: 1 }).boundingBox()])
    expect(title.y).toBeGreaterThanOrEqual(tabs.y + tabs.height - 2)
    await page.getByRole('button', { name: '달력 보기' }).click()
    await expect.poll(() => top('.cal-day')).toBeLessThanOrEqual(400)
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.evaluate(() => window.scrollTo(0, 0))
    await expect.poll(() => top('.cal-day')).toBeLessThanOrEqual(400)
    await page.getByRole('button', { name: '목록 보기' }).click()
    await expect.poll(() => top('.cal-list-day')).toBeLessThanOrEqual(400)
    expect(await overflow(page)).toBeLessThanOrEqual(0)
  })
}
