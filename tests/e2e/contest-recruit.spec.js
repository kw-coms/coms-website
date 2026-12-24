import { expect, test } from '@playwright/test'
import { autoDriveModals, mockAdminApis, mockOptionalApis } from './visualSupport.js'

// Seoul wall-clock text ("YYYY-MM-DDTHH:mm:ss") for now + a number of hours.
const seoulIn = (hours) => new Date(Date.now() + hours * 3_600_000).toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' }).replace(' ', 'T')

const settings = (extra = {}) => ({
  id: 1, semesterLabel: '2026 Semester Ready', recruitmentStatus: '아무 문구', recruitmentPeriod: '연중', recruitCohort: '60기',
  recruitFee: '2만원', recruitRoom: '복지관 403호', recruitHeadline: '지금 60기 상시 모집 중', homeHeroTitle: "COM's",
  homeHeroCopy: '배우고, 만들고, 성장하는 동아리.', contactLinks: [{ label: 'Mail', href: 'mailto:kwcoms69@gmail.com' }], askEnabled: false,
  recruitMode: 'ALWAYS_OPEN', recruitStartAt: null, recruitEndAt: null, recruitApplyUrl: '', ...extra,
})

const faq = [{ question: '누가 지원할 수 있나요?', answer: '광운대학교 학생이면 누구나요.' }, { question: '회비는 얼마인가요?', answer: '회비 안내 페이지를 확인하세요.' }]

async function expectNoHorizontalScroll(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)
}

async function mockVisitor(page, siteSettings) {
  await mockOptionalApis(page)
  await page.route('**/api/site-settings', (route) => route.fulfill({ json: siteSettings }))
  await page.route('**/api/recruit/faq', (route) => route.fulfill({ json: faq }))
  await page.route('**/api/club-activities/**', (route) => route.fulfill({ status: 200, json: [] }))
  await page.addInitScript(() => window.sessionStorage.setItem('coms.intro.played:v1', '1'))
}

test.describe('external contests on the calendar', () => {
  const contest = () => ({
    source: 'CODEFORCES', title: 'Codeforces Round 9999 (Div. 2)', startAt: '2026-12-15T05:00:00Z',
    endAt: '2026-12-15T07:00:00Z', url: 'https://codeforces.com/contest/9999', category: 'ALGORITHM',
  })

  test('members get a toggle chip, a quiet outlined contest with KST time and link, and the choice is remembered', async ({ page }) => {
    // A fixed Seoul moment (2026-12-15 14:00 KST) so the test never runs across midnight.
    await page.clock.setFixedTime(new Date('2026-12-15T05:00:00Z'))
    await mockAdminApis(page)
    await autoDriveModals(page)
    let requests = 0
    await page.route('**/api/contests/external**', (route) => { requests += 1; return route.fulfill({ json: [contest()] }) })
    await page.goto('/monthly-calendar')

    // Off until asked for.
    const chip = page.getByTestId('calendar-external-toggle')
    await expect(chip).toHaveAttribute('aria-pressed', 'false')
    // Off, it still says how many there are.
    await expect(chip).toHaveText('대회1')
    await expect(page.locator('.cal-day-contests')).toHaveCount(0)
    await chip.click()
    await expect(chip).toHaveAttribute('aria-pressed', 'true')
    // The grid draws no contest bar, only a count where a line is free.
    const count = page.locator('.cal-day-contests')
    await expect(count).toHaveText('대회 1')

    // Today is the open day: its agenda folds the contest, then lists Seoul time, length and the link.
    await page.getByTestId('calendar-agenda').getByRole('button', { name: '대회 1건' }).click()
    const row = page.getByTestId('calendar-agenda').locator('.cal-row-external').first()
    await expect(row).toContainText('Codeforces Round 9999')
    await expect(row).toContainText('KST')
    await expect(row).toContainText('2시간 진행')
    await expect(row).toContainText('외부 대회 · CF')
    const link = row.getByRole('link', { name: /대회 페이지 열기/ })
    await expect(link).toHaveAttribute('href', 'https://codeforces.com/contest/9999')
    await expect(link).toHaveAttribute('rel', /noopener/)
    // Club-schedule admin actions are not offered for an outside contest.
    await expect(row.getByRole('button', { name: /날짜 일정/ })).toHaveCount(0)

    // The category filter narrows the overlay.
    await page.getByTestId('calendar-external-category').selectOption('CTF')
    await expect(count).toHaveCount(0)
    await page.getByTestId('calendar-external-category').selectOption('ALGORITHM')
    await expect(count).toHaveCount(1)

    await page.reload()
    await expect(page.getByTestId('calendar-external-toggle')).toHaveAttribute('aria-pressed', 'true')
    await expect(count).toHaveCount(1)
    await chip.click()
    await expect(chip).toHaveAttribute('aria-pressed', 'false')
    await expect(count).toHaveCount(0)
    await page.reload()
    await expect(page.getByTestId('calendar-external-toggle')).toHaveAttribute('aria-pressed', 'false')
    await expect(count).toHaveCount(0)
    expect(requests).toBeGreaterThan(0)
  })

  test('a failed contest request leaves the club calendar usable', async ({ page }) => {
    await mockAdminApis(page)
    await page.route('**/api/contests/external**', (route) => route.fulfill({ status: 500, json: { message: 'x' } }))
    await page.goto('/monthly-calendar')
    await page.getByTestId('calendar-external-toggle').click()
    await expect(page.getByText('외부 대회를 불러오지 못했습니다.')).toBeVisible()
    await expect(page.locator('.cal-grid')).toBeVisible()
  })

  test('the calendar subscribe panel can add ?external=1 to the feed addresses', async ({ page }) => {
    await mockAdminApis(page)
    await page.route('**/api/calendar/feed', (route) => route.fulfill({ json: { active: false } }))
    await page.route('**/api/contests/external**', (route) => route.fulfill({ json: [] }))
    await page.goto('/monthly-calendar')
    const panel = page.getByTestId('calendar-subscribe')
    await panel.locator('summary').click()
    await panel.getByLabel(/외부 대회\(Codeforces·CTFtime\)도 함께 구독/).check()
    await expect(panel.getByRole('textbox', { name: '공개 일정 주소' })).toHaveValue(/public\.ics\?external=1&school=1$/)
  })

  test('the algorithm external page lists the next contests without duplicating the problem list', async ({ page }) => {
    await mockOptionalApis(page)
    await page.route('**/api/study/algorithms/external', (route) => route.fulfill({ json: { source: 'Codeforces', updatedAt: null, snapshot: true, problems: [] } }))
    await page.route('**/api/contests/external**', (route) => route.fulfill({ json: [contest()] }))
    await page.goto('/study/algorithms/external')
    const box = page.getByTestId('upcoming-contests')
    await expect(box).toContainText('Codeforces Round 9999')
    await expect(box.getByRole('link').first()).toHaveAttribute('href', 'https://codeforces.com/contest/9999')
  })
})

test.describe('recruiting mode drives the public wording', () => {
  const cases = [
    ['ALWAYS_OPEN', {}, '60기 상시 모집 중', true],
    ['PERIOD before start', { recruitMode: 'PERIOD', recruitStartAt: seoulIn(72), recruitEndAt: seoulIn(240) }, '모집 예정 (', false],
    ['PERIOD during', { recruitMode: 'PERIOD', recruitStartAt: seoulIn(-48), recruitEndAt: seoulIn(24 * 5 + 1) }, '모집 중 · D-', true],
    ['PERIOD after end', { recruitMode: 'PERIOD', recruitStartAt: seoulIn(-240), recruitEndAt: seoulIn(-24) }, '모집 마감', false],
    ['CLOSED', { recruitMode: 'CLOSED' }, '모집 마감', false],
  ]
  for (const [name, extra, text, canApply] of cases) {
    test(`/recruit shows ${name}`, async ({ page }) => {
      await mockVisitor(page, settings(extra))
      await page.goto('/recruit')
      await expect(page.getByTestId('recruit-facts')).toContainText(text)
      await expect(page.getByTestId('recruit-faq')).toContainText('누가 지원할 수 있나요?')
      if (canApply) {
        await expect(page.getByTestId('recruit-alert')).toHaveCount(0)
        await expect(page.getByRole('button', { name: /지원서 제출|제출하기|지원하기/ }).first()).toBeVisible()
      } else {
        await expect(page.getByTestId('recruit-alert')).toBeVisible()
        await expect(page.getByTestId('recruit-closed')).toBeVisible()
      }
    })
  }

  test('the mode text wins over a stale status line, and the notice page agrees', async ({ page }) => {
    await mockVisitor(page, settings({ recruitMode: 'CLOSED', recruitmentStatus: '상시 모집 중' }))
    await page.goto('/recruit-notice')
    await expect(page.getByRole('main').getByText('모집 마감').first()).toBeVisible()
    await expect(page.getByRole('button', { name: '모집 알림 받기' })).toBeVisible()
  })

  test('the 403 home hero offers the alert instead of the application when closed, and the door is not open', async ({ page }) => {
    await page.addInitScript(() => { localStorage.setItem('kwcoms-appearance-theme:v1', 'room403'); localStorage.setItem('kwcoms-theme-mode:v2', 'dark') })
    await mockVisitor(page, settings({ recruitMode: 'CLOSED' }))
    await page.goto('/')
    await expect(page.getByRole('link', { name: /^60기 모집 알림/ }).first()).toHaveAttribute('href', '/recruit')
    await expect(page.getByText('지금 열림')).toHaveCount(0)
  })

  test('an external apply link replaces the built-in form', async ({ page }) => {
    await mockVisitor(page, settings({ recruitApplyUrl: 'https://forms.gle/abc' }))
    await page.goto('/recruit')
    const link = page.getByTestId('recruit-external-apply').getByRole('link')
    await expect(link).toHaveAttribute('href', 'https://forms.gle/abc')
    await expect(link).toHaveAttribute('rel', /noopener/)
  })
})

test('a 409 on submit shows the server message, keeps the answers, and flips the page to closed', async ({ page }) => {
  let current = settings()
  await mockVisitor(page, current)
  await page.route('**/api/site-settings', (route) => route.fulfill({ json: current }))
  await page.route('**/api/recruit/apply', (route) => {
    current = settings({ recruitMode: 'CLOSED' })
    return route.fulfill({ status: 409, json: { message: '지금은 모집 기간이 아닙니다.' } })
  })
  await page.goto('/recruit')
  await page.locator('#name').fill('홍길동')
  await page.locator('#studentId').fill('2026000001')
  await page.locator('#department').fill('컴퓨터정보공학부')
  await page.locator('#phone').fill('010-1234-5678')
  await page.locator('#email').fill('a@example.com')
  await page.locator('#motive').fill('배우고 싶어요')
  await page.locator('#expectation').fill('성장하고 싶어요')
  await page.getByRole('checkbox', { name: /개인정보 수집·이용에 동의/ }).check()
  await page.getByRole('button', { name: /지원서 제출|제출하기/ }).click()

  const closed = page.getByTestId('recruit-closed')
  await expect(closed.getByRole('alert')).toContainText('지금은 모집 기간이 아닙니다.')
  await expect(page.getByTestId('recruit-alert')).toBeVisible()
  await expect(page.locator('#motive')).toHaveCount(0)
})

test.describe('recruit alert sign-up', () => {
  test.beforeEach(async ({ page }) => {
    await mockVisitor(page, settings({ recruitMode: 'CLOSED' }))
  })

  test('validates the address and consent before sending, links to /privacy, and posts once', async ({ page }) => {
    const bodies = []
    await page.route('**/api/recruit-alerts', (route) => { bodies.push(route.request().postDataJSON()); return route.fulfill({ status: 202, json: { message: '확인 메일을 보냈습니다. 몇 분 안에 도착합니다.' } }) })
    await page.goto('/recruit')
    const box = page.getByTestId('recruit-alert')
    await expect(box.getByRole('link', { name: '개인정보처리방침' })).toHaveAttribute('href', '/privacy')

    await box.getByRole('button', { name: '모집 알림 받기' }).click()
    await expect(box.getByText('이메일 주소를 확인해주세요.')).toBeVisible()
    await expect(box.getByText('개인정보 수집·이용에 동의해주세요.')).toBeVisible()
    await box.getByRole('textbox', { name: /^이메일/ }).fill('not-an-email')
    await box.getByRole('checkbox').check()
    await box.getByRole('button', { name: '모집 알림 받기' }).click()
    await expect(box.getByText('이메일 주소를 확인해주세요.')).toBeVisible()
    expect(bodies).toHaveLength(0)

    await box.getByRole('textbox', { name: /^이메일/ }).fill('visitor@example.com')
    await box.getByLabel('이름 (선택)').fill('방문자')
    await box.getByRole('button', { name: '모집 알림 받기' }).click()
    await expect(box.getByRole('status')).toContainText('확인 메일을 보냈습니다')
    expect(bodies).toEqual([{ email: 'visitor@example.com', name: '방문자', consent: true }])
  })

  test('a server refusal (too many requests) is shown and the form stays', async ({ page }) => {
    await page.route('**/api/recruit-alerts', (route) => route.fulfill({ status: 429, json: { message: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.' } }))
    await page.goto('/recruit')
    const box = page.getByTestId('recruit-alert')
    await box.getByRole('textbox', { name: /^이메일/ }).fill('visitor@example.com')
    await box.getByRole('checkbox').check()
    await box.getByRole('button', { name: '모집 알림 받기' }).click()
    await expect(box.getByRole('alert')).toContainText('요청이 너무 많습니다')
    await expect(box.getByRole('textbox', { name: /^이메일/ })).toBeVisible()
  })

  test('confirm and unsubscribe links carry the token in the fragment and act only on a click', async ({ page }) => {
    const posts = []
    await page.route('**/api/recruit-alerts/confirm', (route) => { posts.push(['confirm', route.request().url(), route.request().postDataJSON()]); return route.fulfill({ json: { message: '모집 알림 신청이 확인되었습니다.' } }) })
    await page.route('**/api/recruit-alerts/unsubscribe', (route) => { posts.push(['unsubscribe', route.request().url(), route.request().postDataJSON()]); return route.fulfill({ json: { message: '모집 알림 신청을 삭제했습니다.' } }) })

    await page.goto('/recruit/alerts/confirm#t=abc')
    expect(posts).toHaveLength(0)
    await page.getByRole('button', { name: '신청 확인' }).click()
    await expect(page.getByRole('status').filter({ hasText: '확인되었습니다' })).toBeVisible()
    expect(posts).toEqual([['confirm', expect.not.stringContaining('abc'), { token: 'abc' }]])
    await expect(page).toHaveURL(/\/recruit\/alerts\/confirm$/)

    await page.goto('/recruit/alerts/unsubscribe#t=xyz')
    expect(posts).toHaveLength(1)
    await page.getByRole('button', { name: '신청 삭제' }).click()
    await expect(page.getByRole('status').filter({ hasText: '삭제했습니다' })).toBeVisible()
    expect(posts[1]).toEqual(['unsubscribe', expect.not.stringContaining('xyz'), { token: 'xyz' }])

    // An old query-string link has no token to use.
    await page.goto('/recruit/alerts/confirm?token=abc')
    await expect(page.getByRole('alert')).toContainText('링크가 올바르지 않습니다')
    expect(posts).toHaveLength(2)
  })
})

test.describe('admin', () => {
  test('opening recruitment from closed asks first and names how many confirmed subscribers get mail', async ({ page }) => {
    await mockAdminApis(page)
    await page.route('**/api/club-room', (route) => route.fulfill({ json: { doorCode: '1234' } }))
    await page.route('**/api/recruit/faq', (route) => route.fulfill({ json: faq }))
    await page.route('**/api/admin/recruit-alerts', (route) => route.fulfill({ json: { count: 5, confirmedCount: 3, items: [] } }))
    let saved = null
    await page.route('**/api/admin/site-settings', (route) => {
      if (route.request().method() === 'PUT') { saved = route.request().postDataJSON(); return route.fulfill({ json: { ...settings(saved), askInboxEmail: '' } }) }
      return route.fulfill({ json: { ...settings({ recruitMode: 'CLOSED' }), askInboxEmail: '' } })
    })
    await page.goto('/admin?tab=site-settings')
    await page.getByTestId('recruit-mode-fields').getByRole('combobox', { name: '모집 방식' }).selectOption('ALWAYS_OPEN')
    await page.getByRole('button', { name: '게시하기' }).click()
    await expect(page.getByText('확인된 신청자 3명에게 모집 알림 메일이 나갑니다.')).toBeVisible()
    expect(saved).toBeNull()
    await page.getByRole('button', { name: '취소' }).click()
    expect(saved).toBeNull()
    await page.getByRole('button', { name: '게시하기' }).click()
    await page.getByRole('dialog').getByRole('button', { name: /확인|게시/ }).click()
    await expect.poll(() => saved?.recruitMode).toBe('ALWAYS_OPEN')
  })

  test('switching to a recruiting period publishes the mode, dates (KST) and apply link', async ({ page }) => {
    await mockAdminApis(page)
    await page.route('**/api/club-room', (route) => route.fulfill({ json: { doorCode: '1234' } }))
    await page.route('**/api/recruit/faq', (route) => route.fulfill({ json: faq }))
    let saved = null
    await page.route('**/api/admin/site-settings', (route) => {
      if (route.request().method() === 'PUT') { saved = route.request().postDataJSON(); return route.fulfill({ json: { ...settings(saved), askInboxEmail: '' } }) }
      return route.fulfill({ json: { ...settings(), askInboxEmail: '' } })
    })
    await page.goto('/admin?tab=site-settings')
    const fields = page.getByTestId('recruit-mode-fields')
    await expect(fields.getByRole('combobox', { name: '모집 방식' })).toHaveValue('ALWAYS_OPEN')
    await expect(page.getByTestId('recruit-mode-preview')).toContainText('60기 상시 모집 중')

    await fields.getByRole('combobox', { name: '모집 방식' }).selectOption('PERIOD')
    await page.getByRole('button', { name: '게시하기' }).click()
    await expect(page.getByText('기간 모집은 시작과 마감 시각을')).toBeVisible()
    expect(saved).toBeNull()

    await fields.getByLabel('모집 시작 (한국 시간)').fill('2030-03-04T09:00')
    await fields.getByLabel('모집 마감 (한국 시간)').fill('2030-03-18T18:00')
    await fields.getByLabel('지원 링크 (선택)').fill('https://forms.gle/abc')
    await expect(page.getByTestId('recruit-mode-preview')).toContainText('모집 예정 (3월 4일 시작)')
    await page.getByRole('button', { name: '게시하기' }).click()
    await expect.poll(() => saved).not.toBeNull()
    expect(saved).toMatchObject({ recruitMode: 'PERIOD', recruitStartAt: '2030-03-04T09:00', recruitEndAt: '2030-03-18T18:00', recruitApplyUrl: 'https://forms.gle/abc' })
  })

  test('the recruiting FAQ is edited as question/answer pairs', async ({ page }) => {
    await mockAdminApis(page)
    await page.route('**/api/club-room', (route) => route.fulfill({ json: { doorCode: '1234' } }))
    await page.route('**/api/admin/site-settings', (route) => route.fulfill({ json: { ...settings(), askInboxEmail: '' } }))
    let sent = null
    await page.route('**/api/recruit/faq', (route) => route.fulfill({ json: sent ?? faq }))
    await page.route('**/api/admin/recruit-faq', (route) => { sent = route.request().postDataJSON().items; return route.fulfill({ json: sent }) })
    await page.goto('/admin?tab=site-settings')
    const card = page.getByTestId('admin-recruit-faq')
    await card.getByRole('button', { name: '질문 추가' }).click()
    await card.getByRole('button', { name: '질문 저장' }).click()
    await expect(page.getByText('질문과 답을 모두 채워주세요')).toBeVisible()
    await card.getByRole('textbox', { name: '질문 3' }).fill('면접이 있나요?')
    await card.getByRole('textbox', { name: '답' }).last().fill('따로 면접은 없습니다.')
    await card.getByRole('button', { name: '질문 3 위로' }).click()
    await card.getByRole('button', { name: '질문 저장' }).click()
    await expect.poll(() => sent?.length).toBe(3)
    expect(sent[1]).toEqual({ question: '면접이 있나요?', answer: '따로 면접은 없습니다.' })
  })

  test('subscribers are listed with a count, exported as CSV, and deleted after a confirmation', async ({ page }) => {
    await mockAdminApis(page)
    await autoDriveModals(page)
    let rows = [
      { id: 1, email: 'a@example.com', name: '가', confirmed: true, createdAt: '2026-12-01T10:00:00', confirmedAt: '2026-12-01T10:05:00', notifiedAt: null },
      { id: 2, email: 'b@example.com', name: '', confirmed: false, createdAt: '2026-12-02T10:00:00', confirmedAt: null, notifiedAt: null },
    ]
    await page.route('**/api/admin/recruit-alerts', (route) => route.fulfill({ json: { count: rows.length, confirmedCount: rows.filter((r) => r.confirmed).length, items: rows } }))
    await page.route('**/api/admin/recruit-alerts/export.csv', (route) => route.fulfill({ body: '이메일\r\n"a@example.com"', headers: { 'content-type': 'text/csv' } }))
    await page.route('**/api/admin/recruit-alerts/1', (route) => { rows = rows.filter((r) => r.id !== 1); return route.fulfill({ status: 204 }) })
    await page.goto('/admin?tab=recruit')
    const panel = page.getByTestId('admin-recruit-alerts')
    await expect(panel).toContainText('전체 2명 · 확인 1명')
    await expect(panel).toContainText('a@example.com')
    const [download] = await Promise.all([page.waitForEvent('download'), panel.getByRole('button', { name: '신청자 목록 내려받기 (CSV)' }).click()])
    expect(download.suggestedFilename()).toMatch(/^recruit-alerts-\d{4}-\d{2}-\d{2}\.csv$/)
    await panel.getByRole('button', { name: 'a@example.com 삭제' }).click()
    await expect(panel).toContainText('전체 1명 · 확인 0명')
    await expect(panel).not.toContainText('a@example.com')
  })
})

test.describe('phone width', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('the closed recruit page, the calendar with contests and the admin pages do not scroll sideways', async ({ page }) => {
    await mockVisitor(page, settings({ recruitMode: 'CLOSED' }))
    await page.goto('/recruit')
    await expect(page.getByTestId('recruit-alert')).toBeVisible()
    await expectNoHorizontalScroll(page)

    await mockAdminApis(page)
    await page.route('**/api/contests/external**', (route) => route.fulfill({ json: [{ source: 'CTFTIME', title: '아주 긴 이름의 국제 CTF 대회 2026 Finals Qualifier Round', startAt: new Date().toISOString(), endAt: new Date(Date.now() + 50 * 3_600_000).toISOString(), url: 'https://ctftime.org/event/1/', category: 'CTF' }] }))
    await page.goto('/monthly-calendar')
    // Phones open on the list, contests off: turn them on and unfold today's.
    await page.getByTestId('calendar-external-toggle').click()
    await page.getByRole('button', { name: '대회 1건' }).first().click()
    await expect(page.locator('.cal-row-external').first()).toBeVisible()
    await expectNoHorizontalScroll(page)
    await expect(page.getByTestId('calendar-external-toggle')).toBeVisible()
    const chipBox = await page.getByTestId('calendar-external-toggle').boundingBox()
    expect(chipBox.height).toBeGreaterThanOrEqual(44)

    await page.route('**/api/club-room', (route) => route.fulfill({ json: { doorCode: '1234' } }))
    await page.route('**/api/recruit/faq', (route) => route.fulfill({ json: faq }))
    await page.route('**/api/admin/site-settings', (route) => route.fulfill({ json: { ...settings({ recruitMode: 'PERIOD', recruitStartAt: '2030-03-04T09:00:00', recruitEndAt: '2030-03-18T18:00:00' }), askInboxEmail: '' } }))
    await page.goto('/admin?tab=site-settings')
    await expect(page.getByTestId('recruit-mode-fields')).toBeVisible()
    await expectNoHorizontalScroll(page)
  })
})
