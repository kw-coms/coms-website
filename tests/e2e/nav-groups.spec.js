import { expect, test } from '@playwright/test'
import { mockAdminApis, mockOptionalApis } from './visualSupport.js'

// The four-group navigation: the panel (keyboard, hover, outside click), every route of the old
// 13-item bar still reachable from the new menu on desktop and on phone, and "자주 가는 곳".

const skipIntro = (page) => page.addInitScript(() => window.sessionStorage.setItem('coms.intro.played:v1', '1'))
const group = (page, name) => page.locator('header nav.nav-groups').getByRole('button', { name, exact: true })
const panel = (page) => page.locator('#nav-panel')

// [group that is opened, entry label, path]: the old bar's routes, then the old Records and Tools menus.
const ROUTES = [
  ['동아리', '소개', '/about'],
  ['동아리', '활동', '/activities'],
  ['동아리', '사진첩', '/albums'],
  ['동아리', '수상 기록', '/records'],
  ['배움', '스터디 자료', '/study'],
  ['배움', '알고리즘 문제', '/study/algorithms'],
  ['배움', 'CTF 문제실', '/study/ctf'],
  ['배움', '외부 일정', '/opportunities'],
  ['동아리', '프로젝트', '/projects'],
  ['동아리', '지원하기', '/recruit'],
  ['멤버', '공지', '/notices'],
  ['동아리', '후원', '/sponsors'],
  ['동아리', '예약·대여', '/booking'],
  ['멤버', '자료실', '/resources'],
  ['멤버', '커뮤니티', '/community'],
  ['도구', '작품', '/apps'],
  ['멤버', '활동 기록', '/activity-log'],
  ['멤버', '소모임', '/groups'],
  ['멤버', '월별 일정', '/monthly-calendar'],
  ['멤버', '회지·인기투표', '/activity-events'],
  ['도구', '모임 신청', '/gatherings'],
  ['도구', '일정 조율', '/meet'],
  ['도구', '출석 체크', '/attendance'],
  ['도구', '조 편성·뽑기', '/draw'],
]
const entry = (scope, label) => scope.getByRole('button', { name: new RegExp(`^${label}( \\(회원 전용\\))?$`) })

test('member and tool destinations keep their order under task headings across menus and footer', async ({ page }) => {
  await mockOptionalApis(page)
  await page.goto('/about')
  await group(page, '멤버').click()
  const desktop = panel(page).locator('[data-nav-col="members"]')
  await expect(desktop.locator('.nav-subsection-title')).toHaveText(['소식·자료', '동아리 활동'])
  await expect(desktop.getByRole('button')).toHaveCount(11)
  const desktopTools = panel(page).locator('[data-nav-col="tools"]')
  await expect(desktopTools.locator('.nav-subsection-title')).toHaveText(['모임 준비', '활동 운영', '부원 작품'])
  await expect(desktopTools.getByRole('button')).toHaveCount(5)

  const footer = page.getByRole('navigation', { name: '사이트맵' })
  await expect(footer.locator('.nav-footer-subsection')).toHaveText(['소식·자료', '동아리 활동', '모임 준비', '활동 운영', '부원 작품'])
  await expect(footer.getByRole('link')).toHaveCount(31)

  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: '메뉴 열기' }).click()
  const mobile = page.locator('#mobile-menu [data-tour-group="members"]')
  await expect(mobile.locator('.nav-m-subsection-title')).toHaveText(['소식·자료', '동아리 활동'])
  await expect(mobile.getByRole('button')).toHaveCount(11)
  const mobileTools = page.locator('#mobile-menu [data-tour-group="tools"]')
  await expect(mobileTools.locator('.nav-m-subsection-title')).toHaveText(['모임 준비', '활동 운영', '부원 작품'])
  await expect(mobileTools.getByRole('button')).toHaveCount(5)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
})

test.describe('desktop panel', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await skipIntro(page)
    await mockOptionalApis(page)
  })

  test('opens by keyboard, walks the columns with Tab, and Escape hands focus back', async ({ page }) => {
    await page.goto('/about')
    const toggle = group(page, '배움')
    await toggle.focus()
    await expect(panel(page)).toHaveCount(0)
    await page.keyboard.press('Enter')
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await expect(toggle).toHaveAttribute('aria-controls', 'nav-panel')
    await expect(panel(page)).toBeVisible()
    // Focus moves to the first entry of the opened group, and Tab goes on in column order.
    await expect(entry(panel(page), '스터디 자료')).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(entry(panel(page), '알고리즘 문제')).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(entry(panel(page), 'CTF 문제실')).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(entry(panel(page), '회로 Lab')).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(entry(panel(page), '외부 일정')).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(entry(panel(page), '공지')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(panel(page)).toHaveCount(0)
    await expect(toggle).toBeFocused()
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    // Space opens it too.
    await page.keyboard.press('Space')
    await expect(panel(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(toggle).toBeFocused()
  })

  test('Tab out of the panel closes it', async ({ page }) => {
    await page.goto('/about')
    await group(page, '도구').focus()
    await page.keyboard.press('Enter')
    await expect(panel(page)).toBeVisible()
    // Past the last entry the focus leaves the panel for the search button.
    for (let i = 0; i < 5; i += 1) await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: '빠른 이동 열기' }).first()).toBeFocused()
    await expect(panel(page)).toHaveCount(0)
  })

  test('hover opens it after a short delay, and leaving closes it', async ({ page }) => {
    await page.goto('/about')
    await group(page, '멤버').hover()
    await expect(panel(page)).toBeVisible()
    await expect(panel(page).getByRole('region', { name: '멤버' })).toHaveAttribute('data-open', 'true')
    // Moving across the bar to another group switches the emphasised column.
    await group(page, '도구').hover()
    await expect(panel(page).getByRole('region', { name: '도구' })).toHaveAttribute('data-open', 'true')
    // Into the panel: it stays open.
    await panel(page).getByRole('region', { name: '배움' }).hover()
    await page.waitForTimeout(450)
    await expect(panel(page)).toBeVisible()
    await page.mouse.move(700, 800)
    await expect(panel(page)).toHaveCount(0)
  })

  test('a panel opened by click stays open when the pointer leaves; only a hover-opened one closes', async ({ page }) => {
    await page.goto('/about')
    await group(page, '멤버').click()
    await expect(panel(page)).toBeVisible()
    await page.mouse.move(700, 850)
    await page.waitForTimeout(500)
    await expect(panel(page)).toBeVisible()
    // Hovering on to another group does not turn it into a hover panel.
    await group(page, '도구').hover()
    await expect(panel(page).getByRole('region', { name: '도구' })).toHaveAttribute('data-open', 'true')
    await page.mouse.move(700, 850)
    await page.waitForTimeout(500)
    await expect(panel(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(panel(page)).toHaveCount(0)
  })

  test('Escape on a hover-opened panel does not take focus from a field being typed in', async ({ page }) => {
    await page.goto('/login')
    const field = page.getByRole('textbox').first()
    await field.focus()
    await group(page, '멤버').hover()
    await expect(panel(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(panel(page)).toHaveCount(0)
    await expect(field).toBeFocused()
  })

  test('a press outside closes it, and a click on the same group toggles it', async ({ page }) => {
    await page.goto('/about')
    await group(page, '동아리').click()
    await expect(panel(page)).toBeVisible()
    await page.mouse.click(700, 880)
    await expect(panel(page)).toHaveCount(0)
    await group(page, '동아리').click()
    await expect(panel(page)).toBeVisible()
    await page.mouse.move(1000, 700)
    await group(page, '동아리').click()
    await expect(panel(page)).toHaveCount(0)
  })

  test('clicking a group the open panel has already followed the pointer to keeps it open', async ({ page }) => {
    await page.goto('/about')
    await group(page, '멤버').click()
    await expect(panel(page).getByRole('region', { name: '멤버' })).toHaveAttribute('data-open', 'true')
    // With the panel open, moving on to another group switches the emphasis at once.
    await group(page, '도구').hover()
    await expect(panel(page).getByRole('region', { name: '도구' })).toHaveAttribute('data-open', 'true')
    // Clicking it now chooses it: the panel must not close.
    await group(page, '도구').click()
    await expect(panel(page).getByRole('region', { name: '도구' })).toHaveAttribute('data-open', 'true')
    // It still stays when the pointer leaves, and the second click on it closes the panel.
    await page.mouse.move(700, 880)
    await page.waitForTimeout(500)
    await expect(panel(page)).toBeVisible()
    await group(page, '도구').click()
    await expect(panel(page)).toHaveCount(0)
  })

  test('the panel rises in about 250ms, and does not animate under reduced motion', async ({ page }) => {
    await page.goto('/about')
    await group(page, '동아리').click()
    const animation = () => panel(page).evaluate((el) => { const s = getComputedStyle(el); return [s.animationName, s.animationDuration] })
    expect(await animation()).toEqual(['nav-panel-in', '0.25s'])
    await page.keyboard.press('Escape')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await group(page, '동아리').click()
    expect((await animation())[0]).toBe('none')
  })

  for (const [button, label, path] of ROUTES) {
    test(`${label} is reachable from the ${button} group (${path})`, async ({ page }) => {
      await page.goto('/')
      await group(page, button).click()
      await entry(panel(page), label).click()
      await expect(page).toHaveURL(new RegExp(`${path}$`))
      await expect(panel(page)).toHaveCount(0)
    })
  }

  test('Lab is reachable from the 배움 group with a full page load', async ({ page }) => {
    await page.goto('/')
    await group(page, '배움').click()
    const request = page.waitForRequest((r) => r.isNavigationRequest() && new URL(r.url()).pathname === '/lab/')
    await entry(panel(page), '회로 Lab').click()
    await request
  })
})

test.describe('frequent places', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await skipIntro(page)
    await mockOptionalApis(page)
  })

  test('no row until three visits; then the top three, most visited first', async ({ page }) => {
    await page.goto('/about')
    await group(page, '동아리').click()
    await expect(panel(page).getByText('자주 가는 곳')).toHaveCount(0)
    await page.evaluate(() => localStorage.setItem('kwcoms-nav-visits:v1', JSON.stringify({ '/about': 1, '/study': 5, '/projects': 3, '/apps': 2 })))
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await group(page, '배움').click()
    const row = panel(page).locator('.nav-frequent')
    await expect(row.getByText('자주 가는 곳')).toBeVisible()
    await expect(row.getByRole('button')).toHaveText([/스터디 자료/, /프로젝트/, /작품/])
    await row.getByRole('button', { name: /프로젝트/ }).click()
    await expect(page).toHaveURL(/\/projects$/)
  })

  test('menu pages are counted as they are visited, and bad stored data is ignored', async ({ page }) => {
    await page.goto('/about')
    // The visit that loaded the page is counted once the header has mounted; then break the stored data.
    await expect.poll(() => page.evaluate(() => localStorage.getItem('kwcoms-nav-visits:v1'))).toBe('{"/about":1}')
    await page.evaluate(() => localStorage.setItem('kwcoms-nav-visits:v1', 'not json'))
    await group(page, '배움').click()
    await entry(panel(page), '스터디 자료').click()
    await expect(page).toHaveURL(/\/study$/)
    await group(page, '동아리').click()
    await entry(panel(page), '프로젝트').click()
    await expect(page).toHaveURL(/\/projects$/)
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('kwcoms-nav-visits:v1') || '{}'))).toEqual({ '/study': 1, '/projects': 1 })
  })

  test('phone menu shows the same row', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    // Seeded before the page loads, so the visit to /about that follows is counted on top of it.
    await page.addInitScript(() => localStorage.setItem('kwcoms-nav-visits:v1', JSON.stringify({ '/study': 5, '/apps': 3 })))
    await page.goto('/about')
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('kwcoms-nav-visits:v1')))).toEqual({ '/study': 5, '/apps': 3, '/about': 1 })
    await page.getByRole('button', { name: '메뉴 열기' }).click()
    await expect(page.getByRole('region', { name: '자주 가는 곳' }).getByRole('button')).toHaveText([/스터디 자료/, /작품/, /소개/])
  })
})

test.describe('phone menu', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test.beforeEach(async ({ page }) => {
    await skipIntro(page)
    await mockOptionalApis(page)
  })

  test('the logo in the open menu is light on dark, like the one in the bar', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('kwcoms-theme-mode:v2', 'dark'))
    await page.goto('/about')
    await page.getByRole('button', { name: '메뉴 열기' }).click()
    await expect(page.locator('.nav-m-brand img')).toHaveCSS('filter', /^invert\(1\)/)
  })

  test('is a full-screen overlay: groups open, page locked, focus trapped, Escape closes', async ({ page }) => {
    await page.goto('/about')
    const toggle = page.getByRole('button', { name: '메뉴 열기' })
    await toggle.click()
    const dialog = page.getByRole('dialog', { name: '메뉴' })
    await expect(dialog).toBeVisible()
    await dialog.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
    const box = await dialog.boundingBox()
    expect(box).toMatchObject({ x: 0, y: 0, width: 390, height: 844 })
    await expect(page.locator('body')).toHaveCSS('overflow', 'hidden')
    // Focus starts inside and cannot leave: Shift+Tab from the first control wraps to the last.
    await expect(page.getByRole('button', { name: '메뉴 닫기' })).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true)
    for (let i = 0; i < 40; i += 1) await page.keyboard.press('Tab')
    expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true)
    // Every entry is at least 44px tall.
    const heights = await dialog.locator('.nav-m-item').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height))
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(44)
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(page.locator('body')).not.toHaveCSS('overflow', 'hidden')
    await expect(toggle).toBeFocused()
  })

  test('the tutorial entry and the login button are in the menu', async ({ page }) => {
    await page.goto('/about')
    await page.getByRole('button', { name: '메뉴 열기' }).click()
    const menu = page.locator('#mobile-menu')
    await expect(menu.getByRole('button', { name: /튜토리얼 시작/ })).toBeVisible()
    await menu.getByRole('button', { name: '로그인', exact: true }).click()
    await expect(page).toHaveURL(/\/login$/)
    await expect(page.getByRole('dialog', { name: '메뉴' })).toHaveCount(0)
  })

  for (const [, label, path] of ROUTES) {
    test(`${label} is reachable from the phone menu (${path})`, async ({ page }) => {
      await page.goto('/')
      await page.getByRole('button', { name: '메뉴 열기' }).click()
      await entry(page.locator('#mobile-menu'), label).click()
      await expect(page).toHaveURL(new RegExp(`${path}$`))
      await expect(page.getByRole('dialog', { name: '메뉴' })).toHaveCount(0)
    })
  }

  test('Lab is reachable from the phone menu with a full page load', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: '메뉴 열기' }).click()
    const request = page.waitForRequest((r) => r.isNavigationRequest() && new URL(r.url()).pathname === '/lab/')
    await entry(page.locator('#mobile-menu'), '회로 Lab').click()
    await request
  })

  test('notifications in the menu own Escape and Tab; the menu trap resumes after', async ({ page }) => {
    await page.unroute('**/api/auth/me').catch(() => {})
    await mockAdminApis(page)
    await page.goto('/about')
    const toggle = page.getByRole('button', { name: '메뉴 열기' })
    await toggle.click()
    const menu = page.getByRole('dialog', { name: '메뉴' })
    const bell = menu.getByRole('button', { name: /알림/ })
    await bell.click()
    const popover = page.getByRole('dialog', { name: '알림' })
    await expect(popover).toBeVisible()
    // Tab and Shift+Tab stay in the popover (it is portaled outside the menu's own trap).
    for (const key of ['Shift+Tab', 'Tab', 'Tab', 'Shift+Tab']) {
      await page.keyboard.press(key)
      expect(await popover.evaluate((el) => el.contains(document.activeElement)), key).toBe(true)
    }
    // One Escape closes only the notifications and returns focus to the bell.
    await page.keyboard.press('Escape')
    await expect(popover).toHaveCount(0)
    await expect(menu).toBeVisible()
    await expect(bell).toBeFocused()
    // The next one closes the menu and returns focus to the hamburger.
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    await expect(toggle).toBeFocused()
  })
})
