import { expect, test } from '@playwright/test'
import { asMember, mockOptionalApis } from './visualSupport.js'

const zoneRoutes = [
  ['게시판 벽', '/notices'],
  ['회로 실습대', '/lab/'],
  ['스터디 테이블', '/study'],
  ['프로젝트 작업대', '/projects'],
  ['행사 달력', '/activities'],
  ['출입문 · 모집', '/recruit-notice'],
  ['문제 풀이석', '/study/algorithms'],
]

test.beforeEach(async ({ page }) => {
  await mockOptionalApis(page)
  await page.route('**/api/club-activities/**', (route) => route.fulfill({ status: 200, json: [] }))
  await page.addInitScript(() => window.sessionStorage.setItem('coms.intro.played:v1', '1'))
})

const useTheme = (page, theme, mode = 'dark') => page.addInitScript(([t, m]) => {
  localStorage.setItem('kwcoms-appearance-theme:v1', t)
  localStorage.setItem('kwcoms-theme-mode:v2', m)
}, [theme, mode])

test('403호 is picked from the appearance control and survives reload', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '화면 설정', exact: true }).scrollIntoViewIfNeeded()
  await page.getByRole('button', { name: '화면 설정', exact: true }).click()
  const group = page.getByRole('dialog', { name: '화면 설정' }).getByRole('radiogroup', { name: '사이트 테마' })
  await expect(group.getByRole('radio')).toHaveCount(6)
  await group.getByRole('radio', { name: '403호' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-appearance-theme', 'room403')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-appearance-theme', 'room403')
})

test('visitor home shows the drawing hero with working zone links', async ({ page }) => {
  await useTheme(page, 'room403')
  await page.goto('/')
  const labels = page.getByRole('navigation', { name: '403호 구역' })
  await expect(labels).toBeVisible()
  await expect(page.locator('.r4-dw')).toBeVisible()
  await expect(page.getByRole('link', { name: /^60기 모집/ })).toHaveAttribute('href', '/recruit')
  await expect(page.getByRole('link', { name: '모집 공지' })).toHaveAttribute('href', '/recruit-notice')
  // The drawing art is made of real links too, so middle-click opens them in a tab.
  await expect(page.locator('.r4-dw a[data-z="study"]').first()).toHaveAttribute('href', '/study')
  for (const [name, href] of zoneRoutes) await expect(labels.getByRole('link', { name: new RegExp(name) })).toHaveAttribute('href', href)
  // Existing home content below the hero stays.
  await expect(page.getByRole('navigation', { name: '홈 한눈에 보기' })).toBeVisible()
  await labels.getByRole('link', { name: /스터디 테이블/ }).hover()
  await expect(page.locator('.r4-dw')).toHaveClass(/hz/)
  await expect(page.locator('.r4-dw .r4-z.on')).toHaveCount(1)
  await labels.getByRole('link', { name: /스터디 테이블/ }).click()
  await expect(page).toHaveURL(/\/study$/)
})

test('member home shows the drawing hero with member destinations, not recruiting ones', async ({ page }) => {
  await useTheme(page, 'room403')
  await asMember(page)
  await page.goto('/')
  const labels = page.getByRole('navigation', { name: '403호 구역' })
  await expect(labels).toBeVisible()
  await expect(page.locator('.r4-dw')).toHaveAttribute('aria-hidden', 'true')
  await expect(labels.getByRole('link', { name: /출입문 · 도구/ })).toHaveAttribute('href', '/booking')
  await expect(page.locator('.r4-dw a[data-z="door"]').first()).toHaveAttribute('href', '/booking')
  await expect(page.getByRole('link', { name: /스터디 모임/ }).first()).toHaveAttribute('href', '/study/groups')
  await expect(page.locator('.room403-hero a[href^="/recruit"]')).toHaveCount(0)
  await expect(page.locator('.room403-hero #recruit')).toHaveCount(0)
  await expect(page.locator('.room403-hero .r4-period')).toHaveCount(0)
  await expect(page.locator('.room403-hero')).not.toContainText('지금 열림')
})

test('member phone layout points the CTAs and the door to member destinations', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await useTheme(page, 'room403')
  await asMember(page)
  await page.goto('/')
  const hero = page.locator('.room403-hero')
  await expect(page.getByRole('navigation', { name: '403호 구역 목록' }).getByRole('link', { name: /출입문 · 도구/ })).toHaveAttribute('href', '/booking')
  await expect(hero.getByRole('link', { name: /스터디 모임/ }).first()).toHaveAttribute('href', '/study/groups')
  await expect(hero.getByRole('link', { name: /^공지$/ }).first()).toHaveAttribute('href', '/notices')
  await expect(hero.locator('a[href^="/recruit"]')).toHaveCount(0)
  await expect(hero.locator('.r4-period')).toHaveCount(0)
  await expect(hero).not.toContainText('커뮤니티는 로그인')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('phone layout lists the zones under a cropped drawing', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await useTheme(page, 'room403')
  await page.goto('/')
  const list = page.getByRole('navigation', { name: '403호 구역 목록' })
  await expect(list.getByRole('link')).toHaveCount(7)
  await expect(page.locator('.r4-tblock')).toHaveCount(0)
  await expect(page.getByRole('navigation', { name: '403호 구역', exact: true })).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('other themes never request the hero chunk', async ({ page }) => {
  const chunks = []
  page.on('request', (request) => { if (/Room403Hero/.test(request.url())) chunks.push(request.url()) })
  for (const [theme, home] of [['standard', '홈 한눈에 보기'], ['blueprint', '전체 페이지']]) {
    await page.context().clearCookies()
    await useTheme(page, theme)
    await page.goto('/')
    await expect(page.locator('html')).toHaveAttribute('data-appearance-theme', theme)
    await expect(page.getByRole('navigation', { name: home })).toBeVisible()
  }
  expect(chunks).toEqual([])
})

test('default theme keeps its home colors', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('data-appearance-theme', 'standard')
  const paint = await page.evaluate(() => {
    const root = getComputedStyle(document.documentElement)
    return { bg: root.getPropertyValue('--app-bg').trim(), accent: root.getPropertyValue('--app-accent').trim(), body: getComputedStyle(document.body).backgroundColor }
  })
  expect(paint.bg).toBe('#101114')
  expect(paint.accent).toBe('#0071e3')
  await expect(page.locator('.r4-dw')).toHaveCount(0)
})

const settingsBody = (extra = {}) => ({
  semesterLabel: '2026 Semester Ready', recruitmentStatus: '상시 모집 중', recruitmentPeriod: '연중', recruitCohort: '60기', recruitFee: '2만원',
  recruitRoom: '복지관 403호', recruitHeadline: '지금 60기 상시 모집 중', homeHeroTitle: "COM's", homeHeroCopy: '배우고, 만들고, 성장하는 동아리.',
  contactLinks: [], askEnabled: false, ...extra,
})

test('the door says open only when the settings load and say recruiting', async ({ page }) => {
  await useTheme(page, 'room403')
  await page.route('**/api/site-settings', (route) => route.fulfill({ json: settingsBody() }))
  await page.goto('/')
  await expect(page.locator('.r4-lab.door')).toContainText('지금 열림')
  await expect(page.locator('.r4-pulse')).toHaveCount(1)
})

test('a failed settings call and a closed recruit never claim the door is open', async ({ page }) => {
  await useTheme(page, 'room403')
  await page.route('**/api/site-settings', (route) => route.fulfill({ status: 500, json: { message: 'x' } }))
  await page.goto('/')
  await expect(page.locator('.r4-lab.door')).toBeVisible()
  await expect(page.locator('.r4-lab.door')).not.toContainText('지금 열림')
  await expect(page.locator('.r4-pulse')).toHaveCount(0)
  await page.unroute('**/api/site-settings')
  await page.route('**/api/site-settings', (route) => route.fulfill({ json: settingsBody({ recruitmentStatus: '모집 마감' }) }))
  await page.reload()
  await expect(page.locator('.r4-lab.door')).not.toContainText('지금 열림')
})

test('admin-length title, copy and an unbroken activity title do not cover the first label', async ({ page }) => {
  await useTheme(page, 'room403')
  await page.route('**/api/site-settings', (route) => route.fulfill({ json: settingsBody({ homeHeroTitle: '가'.repeat(120), homeHeroCopy: '나다라 '.repeat(125).slice(0, 500) }) }))
  await page.route('**/api/club-activities/timeline', (route) => route.fulfill({ json: [{ id: 1, title: 'A'.repeat(140), eventDate: '2099-01-01', resolvedStatus: 'CONFIRMED', kindLabel: '행사', kind: 'ACTIVITY', timelineTerm: '2099', dateLabel: '2099', description: '' }] }))
  for (const width of [1440, 1280, 1120]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/')
    const first = page.locator('.r4-lab[data-zone="board"]')
    await expect(first).toBeVisible()
    const [t, f] = await Promise.all([page.locator('.r4-title').boundingBox(), first.boundingBox()])
    expect(t.y + t.height, `title bottom above label 01 at ${width}`).toBeLessThanOrEqual(f.y)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    const [hint, ttl] = await Promise.all([page.locator('.r4-hint').boundingBox(), page.locator('.r4-stage').boundingBox()])
    // The drawing's own sheet caption sits at y=640 of 660 in the viewBox; the hint must end above it.
    expect(hint.y + hint.height, `hint above sheet caption at ${width}`).toBeLessThanOrEqual(ttl.y + ttl.height * (628 / 660))
    const labels = await page.locator('.r4-lab').evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().toJSON()))
    for (let a = 0; a < labels.length; a++) for (let b = a + 1; b < labels.length; b++) {
      const x = labels[a], y = labels[b]
      expect(x.left < y.right && y.left < x.right && x.top < y.bottom && y.top < x.bottom, `labels ${a} and ${b} overlap at ${width}`).toBe(false)
    }
  }
})

test('opening /#recruit directly puts the apply button in view, on desktop and phone', async ({ page }) => {
  await useTheme(page, 'room403')
  for (const [width, height, sel] of [[1440, 900, '.r4-cta'], [390, 844, '.r4-btn']]) {
    await page.setViewportSize({ width, height })
    await page.goto('/#recruit')
    await expect(page.locator(sel)).toBeInViewport()
    await expect(page.locator('.r4-period').first()).toContainText('모집 기간')
  }
})
