import { expect, test } from '@playwright/test'
import { mockAdminApis, mockOptionalApis } from './visualSupport.js'

// The footer's "화면 설정" control: one button that opens a popover (desktop) or a bottom sheet (phones).
const trigger = (page) => page.getByRole('button', { name: '화면 설정', exact: true })
const dialog = (page) => page.getByRole('dialog', { name: '화면 설정' })

test.beforeEach(async ({ page }) => {
  await mockOptionalApis(page)
  await page.addInitScript(() => window.sessionStorage.setItem('coms.intro.played:v1', '1'))
})

const openFromFooter = async (page) => {
  await trigger(page).scrollIntoViewIfNeeded()
  await trigger(page).click()
  await expect(trigger(page)).toHaveAttribute('aria-expanded', 'true')
  await expect(dialog(page)).toBeVisible()
  await expect(trigger(page)).toHaveAttribute('aria-controls', (await dialog(page).getAttribute('id')) ?? '')
}

test('home layout switches independently of the site theme and survives reload', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('navigation', { name: '홈 한눈에 보기' })).toBeVisible()
  await openFromFooter(page)
  const layouts = dialog(page).getByRole('radiogroup', { name: '홈 구성' })
  await layouts.getByRole('radio', { name: '스크롤형' }).click()
  await expect(page.locator('.scenes-main')).toBeVisible()
  await dialog(page).getByRole('radiogroup', { name: '사이트 테마' }).getByRole('radio', { name: '청사진' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-appearance-theme', 'blueprint')
  // The blueprint theme has its own scroll home (the drawing set) instead of the shared scenes.
  await expect(page.locator('.bp-scroll')).toBeVisible()
  await page.reload()
  await expect(page.locator('.bp-scroll')).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-appearance-theme', 'blueprint')
  await openFromFooter(page)
  await layouts.getByRole('radio', { name: '한눈에 보기' }).click()
  await expect(page.locator('.bp-home').getByRole('link', { name: /오늘의 문제/ })).toHaveAttribute('href', '/study/algorithms#daily-challenge')
  await dialog(page).getByRole('radiogroup', { name: '사이트 테마' }).getByRole('radio', { name: '클래식' }).click()
  await expect(page.getByRole('navigation', { name: '지금 둘러보기' }).getByRole('link', { name: /오늘의 문제/ })).toHaveAttribute('href', '/study/algorithms#daily-challenge')
})

test('home layout can change for this tab when storage rejects writes', async ({ page }) => {
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'kwcoms-home-layout:v1') throw new DOMException('Quota exceeded', 'QuotaExceededError')
      return original.call(this, key, value)
    }
  })
  await page.goto('/')
  await openFromFooter(page)
  await dialog(page).getByRole('radio', { name: '스크롤형' }).click()
  await expect(page.locator('.scenes-main')).toBeVisible()
})

test('site layout changes the home reading order and persists across study and works', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await openFromFooter(page)
  const layouts = dialog(page).getByRole('radiogroup', { name: '화면 구성' })
  await expect(layouts.getByRole('radio', { name: '동아리 소개' })).toHaveAttribute('aria-checked', 'true')
  await layouts.getByRole('radio', { name: '학습 중심' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-site-layout', 'learn')
  await expect(page.locator('.compact-home__hero > :first-child')).toHaveClass(/compact-home__now/)
  await layouts.getByRole('radio', { name: '학습 중심' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(layouts.getByRole('radio', { name: '작품 중심' })).toHaveAttribute('aria-checked', 'true')
  await expect(page.locator('.compact-home__hero > :first-child')).toHaveClass(/compact-home__work-feature/)
  await expect(page.locator('.compact-home__work-feature').getByRole('link', { name: /부원 작품 보기/ })).toHaveAttribute('href', '/apps')
  await dialog(page).getByRole('radiogroup', { name: '사이트 테마' }).getByRole('radio', { name: '청사진' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-appearance-theme', 'blueprint')
  // The blueprint theme has its own one-screen home; it follows the same reading order.
  await expect(page.locator('.bph-view').first()).toHaveAttribute('id', 'projects')
  await expect(page.locator('.bph-view').first().getByRole('link', { name: '부원 작품' })).toHaveAttribute('href', '/apps')
  await page.goto('/study')
  await expect(page.locator('html')).toHaveAttribute('data-site-layout', 'works')
  await expect(page.locator('.study-hub-head')).toHaveCSS('flex-direction', 'column')
  await page.goto('/apps')
  await expect(page.locator('.apps-layout-feature img')).toHaveJSProperty('complete', true)
  await expect(page.locator('.apps-layout-feature').getByRole('link', { name: /회로 Lab 열기/ })).toHaveAttribute('href', '/lab/')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-site-layout', 'works')
  await expect(page.locator('html')).toHaveAttribute('data-appearance-theme', 'blueprint')
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
})

test('compact home keeps public links and member links follow authentication', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('kwcoms-home-layout:v1', 'compact'))
  await page.goto('/#activities')
  const compact = page.locator('.compact-home')
  await expect(page.locator('#activities')).toBeInViewport()
  await expect(compact.getByRole('link', { name: '스터디 자료' })).toHaveAttribute('href', '/study')
  await expect(compact.getByRole('link', { name: '커뮤니티' })).toHaveCount(0)
  await expect(compact.getByRole('link', { name: '문의하기' })).toHaveAttribute('href', '/contact')
  await mockAdminApis(page)
  await page.reload()
  await expect(compact.getByRole('link', { name: '커뮤니티' })).toHaveAttribute('href', '/community')
  await expect(compact.getByRole('link', { name: '월별 일정' })).toHaveAttribute('href', '/monthly-calendar')
  await expect(compact.getByRole('link', { name: '공지사항 보기' })).toHaveAttribute('href', '/notices')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.getByRole('navigation', { name: '홈 한눈에 보기' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
})

test('footer has the three Korean sitemap groups and keeps external destinations', async ({ page }) => {
  await page.goto('/activities')
  const sitemap = page.getByRole('navigation', { name: '사이트맵' })
  await expect(sitemap.getByRole('heading')).toHaveText(['동아리', '배움', '멤버'])
  const paths = await sitemap.getByRole('link').evaluateAll((links) => links.map((link) => link.getAttribute('href')))
  expect(paths).toEqual(['/about', '/activities', '/projects', '/booking', '/recruit', '/study', '/study/groups', '/study/algorithms', '/study/ctf', '/lab/', '/opportunities', '/members', '/notices', '/channels', '/community', '/resources', '/groups', '/activity-events', '/snowdrop/', '/party/', '/forms'])
  await expect(sitemap.getByRole('link', { name: 'CTF 문제실', exact: true })).toHaveAttribute('href', '/study/ctf')
  await expect(sitemap.getByRole('link', { name: '프로젝트' }).locator('[data-member-lock]')).toHaveCount(0)
  await expect(sitemap.getByRole('link', { name: /^예약·대여/ }).locator('[data-member-lock]')).toHaveCount(1)
  await expect(sitemap.getByRole('link', { name: /^커뮤니티/ }).locator('[data-member-lock]')).toHaveCount(1)
  await expect(sitemap.getByRole('link', { name: /^공지/ }).locator('[data-member-lock]')).toHaveCount(0)
  await expect(sitemap.getByRole('link', { name: '자료실' }).locator('[data-member-lock]')).toHaveCount(0)
  await expect(page.locator('.coms-footer-wordmark')).toHaveAttribute('aria-hidden', 'true')
  await expect(page.locator('.coms-footer-wordmark')).toHaveCSS('-webkit-text-stroke-width', '1px')
  for (const [name, url] of [['Instagram', 'https://www.instagram.com/kw_coms'], ['GitHub', 'https://github.com/kw-coms'], ['YouTube', 'https://www.youtube.com/@kw_coms'], ['메일', 'mailto:kwcoms69@gmail.com'], ['개인정보처리방침', '/privacy']]) {
    await expect(page.locator('footer').getByRole('link', { name, exact: true })).toHaveAttribute('href', url)
  }
  let listRequests = 0
  await page.route('**/api/files', (route) => {
    listRequests += 1
    return route.fulfill({ json: [] })
  })
  await sitemap.getByRole('link', { name: '자료실' }).click()
  await expect(page).toHaveURL(/\/resources$/)
  await expect(page.getByRole('heading', { name: '자료실', exact: true })).toBeVisible()
  await expect(page.locator('[data-members-gate]')).toHaveCount(0)
  // The heading is painted before the list is asked for, so the request may still be on its way.
  await expect.poll(() => listRequests).toBeGreaterThan(0)
})

test('signed-in footer removes locks and internal links stay in the SPA', async ({ page }) => {
  await mockAdminApis(page)
  await page.goto('/activities')
  await page.evaluate(() => { window.footerSpaMarker = true })
  const sitemap = page.getByRole('navigation', { name: '사이트맵' })
  await expect(sitemap.locator('[data-member-lock]')).toHaveCount(0)
  await sitemap.getByRole('link', { name: '프로젝트', exact: true }).click()
  await expect(page).toHaveURL(/\/projects$/)
  expect(await page.evaluate(() => window.footerSpaMarker)).toBe(true)
})

test('footer sitemap includes the Lab as a full-page link', async ({ page }) => {
  await page.goto('/activities')
  const sitemap = page.getByRole('navigation', { name: '사이트맵' })
  await expect(sitemap.getByRole('link', { name: '스터디 자료' })).toBeVisible()
  await expect(sitemap.getByRole('link', { name: '회로 Lab' })).toHaveAttribute('href', '/lab/')
  await expect(sitemap.getByRole('link', { name: '지원하기' })).toHaveAttribute('href', '/recruit')
  await expect(sitemap.getByRole('link', { name: '프로젝트' })).toHaveAttribute('href', '/projects')
})

test.describe('desktop popover', () => {
  test('the themed home uses distinct command, desktop and drafting layouts', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.addInitScript(() => localStorage.setItem('kwcoms-home-layout:v1', 'scenes'))
    await page.goto('/')
    const opening = page.locator('#opening')
    await expect(opening.locator('.home-mode-bar')).toBeHidden()
    await openFromFooter(page)
    const choose = (name) => dialog(page).getByRole('radiogroup', { name: '사이트 테마' }).getByRole('radio', { name, exact: true }).click()
    const bounds = (locator) => locator.evaluate((element) => element.getBoundingClientRect().toJSON())

    // 터미널은 장면 홈 대신 자기 스크롤 홈(.tm-scroll)을 쓴다: 소개와 두 버튼이 첫 화면에 있고, 선택은 새로고침 뒤에도 남고,
    // 같은 저장소에서 홈 레이아웃을 compact로 바꾸면 터미널의 한 화면 홈(.tm-home)이 나온다.
    await choose('터미널')
    const terminalHome = page.locator('.tm-scroll')
    await expect(terminalHome).toBeVisible()
    await expect(page.locator('#opening')).toHaveCount(0)
    await expect(terminalHome.getByRole('heading', { level: 1 })).toBeVisible()
    await page.evaluate(() => window.scrollTo(0, 0))
    const terminalIntro = terminalHome.getByRole('link', { name: /활동 둘러보기/ })
    const terminalApply = terminalHome.getByRole('link', { name: /지원하기|모집 알림 받기/ }).first()
    await expect(terminalApply).toBeInViewport()
    await expect(terminalIntro).toBeInViewport()
    expect((await bounds(terminalApply)).left).toBeLessThan((await bounds(terminalIntro)).left)
    await expect.poll(() => page.evaluate(() => localStorage.getItem('kwcoms-appearance-theme:v1'))).toBe('terminal')
    const compactPage = await page.context().newPage()
    await compactPage.addInitScript(() => localStorage.setItem('kwcoms-home-layout:v1', 'compact'))
    await compactPage.goto('/')
    await expect(compactPage.locator('.tm-home')).toBeVisible()
    await expect(compactPage.locator('#tm-intro')).toHaveCount(0)
    await compactPage.evaluate(() => localStorage.setItem('kwcoms-home-layout:v1', 'scenes'))
    await compactPage.close()
    // 청사진과 레트로도 장면 홈의 변형이 아니라 자기 스크롤 홈을 쓴다. 장면 홈의 "동아리 소개" 버튼 동작은 app-smoke가 기본 테마에서 검사한다.
    await choose('청사진')
    await expect(page.locator('.bp-scroll h1')).toBeVisible()
    await expect(page.locator('#opening')).toHaveCount(0)

    await choose('레트로')
    await expect(page.locator('.rs-scroll')).toBeVisible()
    await expect(page.locator('#opening')).toHaveCount(0)
    await expect(page.locator('#main-content h1').first()).toBeVisible()
    await expect(page.getByRole('navigation', { name: '바탕화면 바로가기' })).toBeVisible()
    await expect.poll(() => page.evaluate(() => localStorage.getItem('kwcoms-appearance-theme:v1'))).toBe('retro')
    await dialog(page).getByRole('button', { name: '화면 설정 닫기' }).click()
  })

  test('site theme stays selected across pages and remembers its own accent', async ({ page }) => {
    await page.addInitScript(() => {
      if (!localStorage.getItem('kwcoms-accent-color')) localStorage.setItem('kwcoms-accent-color', '#7440bc')
    })
    await page.goto('/activities')
    const root = page.locator('html')
    const accent = () => root.evaluate((element) => getComputedStyle(element).getPropertyValue('--app-accent').trim())
    await openFromFooter(page)
    const themes = dialog(page).getByRole('radiogroup', { name: '사이트 테마' })
    const choice = (name) => themes.getByRole('radio', { name, exact: true })
    await choice('클래식').focus()
    await page.keyboard.press('ArrowRight')
    await expect(choice('터미널')).toBeFocused()
    await expect(choice('터미널')).toHaveAttribute('aria-checked', 'true')
    await expect(root).toHaveAttribute('data-appearance-theme', 'terminal')
    await expect.poll(accent).toBe('#42e88e')

    await dialog(page).getByRole('button', { name: '라이트', exact: true }).click()
    await expect(root).toHaveAttribute('data-theme-mode', 'light')
    await expect.poll(accent).toBe('#17653e')
    await dialog(page).getByText('폰트와 색상', { exact: true }).click()
    await dialog(page).getByLabel('커스텀 색상 선택').fill('#227a4a')
    await expect.poll(accent).toBe('#227a4a')
    await choice('클래식').click()
    await expect.poll(accent).toBe('#7440bc')
    await choice('터미널').click()
    await expect.poll(accent).toBe('#227a4a')

    await page.goto('/apps')
    await expect(root).toHaveAttribute('data-appearance-theme', 'terminal')
    await expect(root).toHaveAttribute('data-theme-mode', 'light')
    await expect.poll(accent).toBe('#227a4a')
    await openFromFooter(page)
    await expect(choice('터미널')).toHaveAttribute('aria-checked', 'true')
    await dialog(page).getByText('폰트와 색상', { exact: true }).click()
    await dialog(page).getByRole('button', { name: 'Reset', exact: true }).click()
    await expect.poll(accent).toBe('#17653e')
  })

  test('remembers the selected intro and previews it without navigating', async ({ page }) => {
    await page.goto('/activities')
    await openFromFooter(page)
    await dialog(page).getByText('인트로 설정', { exact: true }).click()
    await dialog(page).getByRole('radio', { name: '예전 인트로' }).click()
    await expect.poll(() => page.evaluate(() => localStorage.getItem('kwcoms-intro-style:v1'))).toBe('legacy')
    await dialog(page).getByRole('button', { name: '선택한 인트로 보기' }).click()
    await expect(dialog(page)).toHaveCount(0)
    await expect(page.locator('[data-coms-intro]')).toBeVisible()
    await expect(page).toHaveURL(/\/activities$/)
    await page.locator('.coms-intro-skip').click()
    await expect(page.locator('[data-coms-intro]')).toHaveCount(0)
    await expect(trigger(page)).toBeFocused()
    await page.reload()
    await openFromFooter(page)
    await dialog(page).getByText('인트로 설정', { exact: true }).click()
    await expect(dialog(page).getByRole('radio', { name: '예전 인트로' })).toHaveAttribute('aria-checked', 'true')
  })

  test('accent strength visibly changes and survives a reload', async ({ page }) => {
    await page.goto('/activities')
    await openFromFooter(page)
    await dialog(page).getByText('폰트와 색상', { exact: true }).click()
    const sample = dialog(page).locator('.appearance-accent-preview span').first()
    const before = await sample.evaluate((element) => getComputedStyle(element).backgroundColor)
    await dialog(page).getByRole('radio', { name: '선명하게' }).click()
    await expect(page.locator('html')).toHaveAttribute('data-accent-strength', 'vivid')
    await expect.poll(() => sample.evaluate((element) => getComputedStyle(element).backgroundColor)).not.toBe(before)
    await expect.poll(() => page.evaluate(() => localStorage.getItem('kwcoms-accent-strength:v1'))).toBe('vivid')
    await page.reload()
    await openFromFooter(page)
    await dialog(page).getByText('폰트와 색상', { exact: true }).click()
    await expect(dialog(page).getByRole('radio', { name: '선명하게' })).toHaveAttribute('aria-checked', 'true')
  })

  test('preview respects reduced motion and the light screen-effects mode', async ({ page }) => {
    await page.goto('/activities')
    await openFromFooter(page)
    await dialog(page).getByText('인트로 설정', { exact: true }).click()
    await dialog(page).getByRole('radio', { name: '현재 인트로' }).click()
    const preview = dialog(page).getByRole('button', { name: '선택한 인트로 보기' })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect(preview).toBeDisabled()
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await expect(preview).toBeEnabled()
    await dialog(page).getByRole('radio', { name: '가볍게' }).click()
    await expect(preview).toBeDisabled()
    await dialog(page).getByRole('radio', { name: '끄기' }).click()
    await expect(preview).toBeDisabled()
  })

  test('opens with focus inside; Esc closes it and returns focus to the button', async ({ page }) => {
    await page.goto('/activities')
    await openFromFooter(page)
    await expect(dialog(page)).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(dialog(page)).toHaveCount(0)
    await expect(trigger(page)).toHaveAttribute('aria-expanded', 'false')
    await expect(trigger(page)).toBeFocused()
  })

  test('a click outside closes it', async ({ page }) => {
    await page.goto('/activities')
    await openFromFooter(page)
    await page.locator('.apple-footer-note').click()
    await expect(dialog(page)).toHaveCount(0)
    await expect(trigger(page)).toHaveAttribute('aria-expanded', 'false')
    await expect(trigger(page)).toBeFocused()
  })

  test('a route change closes it', async ({ page }) => {
    await page.goto('/activities')
    await openFromFooter(page)
    // Keyboard navigation: a pointer press on the link would already count as an outside click.
    // A public route: /notices needs a login and redirects to /login, which breaks the goBack() below.
    // The keyboard opens the 동아리 group and moves into it; 프로젝트 is a public entry there.
    await page.locator('.apple-global-nav').getByRole('button', { name: '동아리', exact: true }).focus()
    await page.keyboard.press('Enter')
    const link = page.locator('#nav-panel').getByRole('button', { name: /^프로젝트/ })
    await link.focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/projects/)
    await expect(dialog(page)).toHaveCount(0)
    // Back to the page it was opened on: it stays closed.
    await page.goBack()
    await expect(page).toHaveURL(/\/activities/)
    await expect(dialog(page)).toHaveCount(0)
    await expect(trigger(page)).toHaveAttribute('aria-expanded', 'false')
  })

  test('the low-power notice opens it with the screen-effects choice focused', async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('kwcoms-perf-mode:v1', 'auto')
      const real = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (type, opts) {
        return type === 'webgl' && opts?.failIfMajorPerformanceCaveat ? null : real.call(this, type, opts)
      }
    })
    await page.goto('/activities')
    const notice = page.locator('.coms-perf-notice').filter({ hasText: '가벼운 화면으로 바꿨어요' })
    await notice.getByRole('button', { name: '설정 열기' }).click()
    await expect(dialog(page)).toBeVisible()
    await expect(dialog(page).getByRole('radio', { name: '자동' })).toBeFocused()
  })
})

test.describe('phone bottom sheet', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('new preferences remain reachable without horizontal overflow', async ({ page }) => {
    await page.goto('/activities')
    await openFromFooter(page)
    await dialog(page).getByText('인트로 설정', { exact: true }).click()
    await dialog(page).getByRole('radio', { name: '예전 인트로' }).scrollIntoViewIfNeeded()
    await expect(dialog(page).getByRole('radio', { name: '예전 인트로' })).toBeVisible()
    await dialog(page).getByText('폰트와 색상', { exact: true }).click()
    await dialog(page).getByRole('radio', { name: '선명하게' }).scrollIntoViewIfNeeded()
    await expect(dialog(page).getByRole('radio', { name: '선명하게' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1)
  })

  test('sits above the header and tab bar, traps Tab, and is modal', async ({ page }) => {
    await page.goto('/activities')
    await openFromFooter(page)
    await expect(dialog(page)).toHaveAttribute('aria-modal', 'true')

    await dialog(page).evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished))) // the sheet slides in
    const box = await dialog(page).boundingBox()
    const hit = (x, y) => page.evaluate(([px, py]) => {
      const el = document.elementFromPoint(px, py)
      return { inside: Boolean(el?.closest('[role="dialog"]')), backdrop: Boolean(el?.closest('.appearance-backdrop')) }
    }, [x, y])
    expect((await hit(box.x + box.width / 2, box.y + box.height / 2)).inside).toBe(true)
    expect((await hit(box.x + box.width / 2, box.y + 4)).inside).toBe(true)
    // The backdrop covers the fixed header and the tab bar under it.
    expect((await hit(195, 20)).backdrop).toBe(true)
    expect((await hit(195, 80)).backdrop).toBe(true)

    // Tab stays inside the sheet: wraps from the last control to the first, and back.
    const close = dialog(page).getByRole('button', { name: '화면 설정 닫기' })
    const last = dialog(page).getByText('폰트와 색상', { exact: true })
    await page.keyboard.press('Shift+Tab')
    await expect(last).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(close).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(last).toBeFocused()

    // A press on the backdrop closes it and hands focus back to the button.
    await page.mouse.click(195, 20)
    await expect(dialog(page)).toHaveCount(0)
    await expect(trigger(page)).toBeFocused()
  })
})

test('folio theme turns the aligned layout on and picking another theme turns it off, before and after reload', async ({ page }) => {
  await page.goto('/')
  await openFromFooter(page)
  const themes = dialog(page).getByRole('radiogroup', { name: '사이트 테마' })
  await expect(themes.getByRole('radio')).toHaveCount(7)
  await themes.getByRole('radio', { name: '폴리오' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-appearance-theme', 'folio')
  await expect(page.locator('html')).toHaveAttribute('data-appearance-layout', 'aligned')
  await expect(page.locator('.folio-home h1')).toBeVisible()
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-appearance-layout', 'aligned')
  await openFromFooter(page)
  await themes.getByRole('radio', { name: '클래식' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-appearance-theme', 'standard')
  await expect(page.locator('html')).not.toHaveAttribute('data-appearance-layout', /.*/)
})

for (const width of [320, 390, 1440]) {
  test(`CMS keeps both home layouts and the question widget reachable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 844 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.addInitScript(() => {
      localStorage.setItem('kwcoms-appearance-theme:v1', 'cms')
      localStorage.setItem('kwcoms-home-layout:v1', 'scenes')
    })
    await page.goto('/')
    const film = page.locator('.cms-film')
    await expect(film).toBeVisible()
    for (const name of ['Code', 'Make', 'Share', '모집']) {
      const step = film.getByRole('button', { name, exact: true })
      await step.click()
      await expect(step).toHaveAttribute('aria-current', 'step')
    }
    await expect.poll(() => page.evaluate(() => Math.abs(document.documentElement.scrollHeight - innerHeight - scrollY))).toBeLessThan(2)
    const contacts = film.locator('.apple-footer-bottom')
    await expect(contacts).toContainText("KW COM's. All rights reserved.")
    const links = contacts.getByRole('link')
    await expect(links).toHaveText(['Instagram', 'GitHub', 'YouTube', '메일', '업데이트 소식', '개인정보처리방침'])
    await expect(contacts.getByText('메일')).toHaveAttribute('href', 'mailto:kwcoms69@gmail.com')
    for (const link of await links.all()) await link.click({ trial: true })
    await film.getByRole('button', { name: '질문하기' }).click()
    await expect(page.locator('#coms-ask-panel')).toBeVisible()
    await page.getByRole('button', { name: '질문 창 닫기' }).click()
    await page.getByRole('button', { name: '화면 설정 열기' }).click()
    await dialog(page).getByRole('button', { name: '사이트맵 · 튜토리얼' }).click()
    await expect(page.getByRole('navigation', { name: '사이트맵' })).toBeVisible()
    await trigger(page).click()
    await dialog(page).getByRole('radio', { name: '한눈에 보기' }).click()
    await page.keyboard.press('Escape')
    const compact = page.locator('.cms-home')
    await expect(compact).toBeVisible()
    await expect(page.locator('.apple-footer-bottom').getByRole('link')).toHaveCount(6)
    for (const path of ['/about', '/activities', '/study', '/apps', '/hackathon', '/lab/']) {
      await expect(compact.locator(`a[href="${path}"]`)).toBeVisible()
    }
    await expect(page.locator('html')).toHaveAttribute('data-appearance-theme', 'cms')
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    await compact.getByRole('button', { name: '스크롤형 보기' }).click()
    await expect(film).toBeVisible()
  })
}

test('CMS hands the C face directly from the cube to Code on scroll and rewind', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('kwcoms-appearance-theme:v1', 'cms')
    localStorage.setItem('kwcoms-home-layout:v1', 'scenes')
    localStorage.setItem('kwcoms-perf-mode:v1', 'full')
  })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/')
  await expect(page.locator('.cms-film')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  for (const [width, height] of [[1440,900], [390,844], [320,568]]) {
    await page.setViewportSize({width, height})
    for (const progress of [0.135, 0.268, 0.135]) {
      await page.evaluate(p => window.scrollTo({top: (document.documentElement.scrollHeight - innerHeight) * p, behavior: 'instant'}), progress)
      if (progress === 0.268) {
        await expect(page.locator('.cms-code img')).toHaveAttribute('src', '/cms/0-18.webp')
        continue
      }
      await expect(page.locator('.cms-cube')).toHaveAttribute('src', '/cms/047.webp')
      await expect(page.locator('.cms-code img')).toHaveAttribute('src', '/cms/0-00.webp')
      await expect.poll(() => page.evaluate(() => {
        const cube = document.querySelector('.cms-cube').getBoundingClientRect()
        const c = document.querySelector('.cms-code img').getBoundingClientRect()
        return Math.max(
          Math.abs(c.x + c.width / 2 - cube.x - cube.width * 272 / 888),
          Math.abs(c.y + c.height / 2 - cube.y - cube.height * 576 / 888),
          Math.abs(c.width - cube.width * 720 * 0.68 / 888),
        )
      })).toBeLessThan(2)
    }
  }
})

test.describe('first visit', () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  test('CMS is light and scrollable on first entry, then remembers the classic theme', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('html')).toHaveAttribute('data-appearance-theme', 'cms')
    await expect(page.locator('html')).toHaveAttribute('data-theme-mode', 'light')
    await expect(page.locator('.cms-film')).toBeVisible()
    await expect(page.locator('[data-coms-intro]')).toHaveCount(0)
    await page.getByRole('button', { name: '화면 설정 열기' }).click()
    await dialog(page).getByRole('radio', { name: '클래식' }).click()
    await expect(page.locator('html')).toHaveAttribute('data-appearance-theme', 'standard')
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-appearance-theme', 'standard')
  })
})

test('CMS compact has its own opening, responsive S and a still reduced-motion state', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(() => {
    localStorage.setItem('kwcoms-appearance-theme:v1', 'cms')
    localStorage.setItem('kwcoms-home-layout:v1', 'scenes')
    localStorage.setItem('kwcoms-perf-mode:v1', 'full')
    sessionStorage.setItem('kwcoms-cms-hint:v1', '1')
  })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/')
  const mark = page.locator('.cms-cover h1 svg')
  await expect(mark).toBeVisible()
  const shape = await mark.locator('path').evaluateAll(paths => paths.map(path => path.getAttribute('d')))
  expect(await page.locator('.cms-demo svg path').evaluateAll(paths => paths.map(path => path.getAttribute('d')))).toEqual(shape)
  await page.locator('.cms-cover button').click()
  const cube = page.locator('.cms-home__cube')
  await expect(cube).toHaveAttribute('src', /\/cms\/open\/0-0[1-8]\.webp/)
  const logo = page.locator('.cms-home h1 svg')
  expect(await logo.locator('path').evaluateAll(paths => paths.map(path => path.getAttribute('d')))).toEqual(shape)
  const box = await logo.boundingBox()
  await page.mouse.move(box.x + box.width * .91, box.y + box.height * .6)
  await expect(cube).toHaveAttribute('src', '/cms/open/2-08.webp')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(cube).toHaveAttribute('src', '/cms/000.webp')
  await expect(logo.locator('path').last()).toHaveCSS('transform', 'none')
})

test('CMS opening plays once, maps each initial to its face, and yields to scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(() => {
    localStorage.setItem('kwcoms-appearance-theme:v1', 'cms')
    localStorage.setItem('kwcoms-home-layout:v1', 'scenes')
    localStorage.setItem('kwcoms-perf-mode:v1', 'full')
  })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/')
  const title = page.getByRole('heading', { name: 'COM’s', level: 1 })
  const cube = page.locator('.cms-cube')
  await expect(title).toBeVisible()
  await expect(cube).toHaveAttribute('src', /\/cms\/open\/0-0[1-6]\.webp/)
  const glyphs = title.locator('path')
  await expect(glyphs).toHaveCount(5)
  expect(await glyphs.evaluateAll(paths => paths.every(path => {
    const fill = getComputedStyle(path).fill
    return fill !== 'none' && fill !== 'rgba(0, 0, 0, 0)'
  }))).toBe(true)
  await page.evaluate(() => window.scrollTo({ top: 12, behavior: 'instant' }))
  await expect(page.locator('.cms-pin')).toHaveAttribute('data-moving', '')
  await expect(cube).toHaveAttribute('src', '/cms/001.webp')
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
  await expect(cube).toHaveAttribute('src', '/cms/000.webp')
  const box = await title.boundingBox()
  for (const [i, position] of [94, 497, 700].entries()) {
    await page.mouse.move(box.x + box.width * position / 770, box.y + box.height / 2)
    await expect(cube).toHaveAttribute('src', `/cms/open/${i}-08.webp`)
  }
  const bounds = await cube.boundingBox()
  await page.mouse.move(bounds.x + bounds.width * .28, bounds.y + bounds.height * .6)
  await expect(cube).toHaveAttribute('src', '/cms/open/0-08.webp')
  await page.keyboard.press('Tab')
  await expect(cube).toHaveAttribute('src', '/cms/000.webp')
  await page.reload()
  await expect(title).toBeVisible()
  await expect(cube).toHaveAttribute('src', '/cms/000.webp')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.mouse.move(box.x + box.width * .12, box.y + box.height / 2)
  await expect(cube).toHaveAttribute('src', '/cms/000.webp')
  await expect(page.locator('.cms-cover path').first()).toHaveCSS('transform', 'none')
})

for (const theme of ['standard', 'terminal', 'retro', 'room403', 'blueprint', 'folio', 'cms']) {
  test(`shared header settings in ${theme} preserve focus and all public destinations`, async ({ page }) => {
    await page.addInitScript(t => {
      localStorage.setItem('kwcoms-appearance-theme:v1', t)
      localStorage.setItem('kwcoms-home-layout:v1', 'scenes')
    }, theme)
    for (const [path, width] of [['/', 320], ['/about', 1280]]) {
      await page.setViewportSize({ width, height: width === 320 ? 568 : 800 })
      await page.goto(path)
      await expect(page.locator('html')).toHaveAttribute('data-appearance-theme', theme)
      const settings = page.getByRole('button', { name: '화면 설정 열기' })
      await settings.click()
      await expect(dialog(page)).toBeInViewport()
      await page.keyboard.press('Escape')
      await expect(settings).toBeFocused()
      await settings.click()
      await dialog(page).getByRole('button', { name: '사이트맵 · 튜토리얼' }).click()
      await expect(page.getByRole('navigation', { name: '사이트맵' })).toBeVisible()
      await expect(page.locator('.appearance-tour-trigger')).toBeVisible()
      await expect(page.locator('.apple-footer-bottom a')).toHaveCount(6)
      await expect(page.locator('.apple-footer-bottom a[href*="discord"]')).toHaveCount(0)
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
    }
  })
}

test('CMS reading pages keep Korean titles open and captions quieter than the text', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => localStorage.setItem('kwcoms-appearance-theme:v1', 'cms'))
  await page.goto('/updates')
  const title = page.locator('#main-content h1')
  await expect(title).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const tracking = await title.evaluate(el => {
    const style = getComputedStyle(el)
    return parseFloat(style.letterSpacing) / parseFloat(style.fontSize)
  })
  expect(tracking).toBeGreaterThanOrEqual(-0.03)
  const entry = page.locator('#main-content li').first()
  await expect(entry.locator('p')).toHaveCSS('font-size', '15px')
  await expect(entry.locator('span').first()).toHaveCSS('font-size', '13px')
  await expect(entry.locator('span').first()).toHaveCSS('font-weight', '500')
})
