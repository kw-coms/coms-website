import { expect, test } from '@playwright/test'
import { mockAdminApis, mockOptionalApis, signInHint } from './visualSupport.js'

// The PWA service worker precaches the TourOverlay chunk. Once it controls the page, the chunk is
// served from its cache and page.route never sees the request, so the chunk-failure tests would
// depend on how fast the worker installs. The tour does not depend on the worker: keep it off here.
test.use({ serviceWorkers: 'block' })

// Members get a first-visit tour. Anyone can start a tour from the footer, quick jump or mobile menu.
//
// Self-starting is off in automated browsers (navigator.webdriver) so it cannot cover other
// specs' pages; these tests switch it back on with the same localStorage key the app reads.
const FORCE_AUTO = 'coms.tour.force-auto:v1'

const tour = (page) => page.locator('[data-site-tour][role="dialog"]')
const readyTour = (page) => expect(page.locator('.coms-tour')).toHaveAttribute('data-tour-ready', 'true')
const entry = (page, group, path) => page.locator(`[data-tour-group="${group}"] [data-tour-path="${path}"]`).filter({ visible: true })
// The overlay's chunk (and its stylesheet): hashed under /assets/ in the build, a plain module path in the dev server.
const TOUR_CHUNK = /\/(assets\/)?TourOverlay[-.].*\.(js|css)|\/TourOverlay\.(tsx|css)/
const footerStart = (page) => page.getByRole('button', { name: '튜토리얼 시작' })

const skipIntro = (page) => page.addInitScript(() => window.sessionStorage.setItem('coms.intro.played:v1', '1'))
const forceAuto = (page) => page.addInitScript((key) => window.localStorage.setItem(key, '1'), FORCE_AUTO)

const asMember = async (page) => {
  await mockAdminApis(page)
  await signInHint(page)
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: { id: 5, studentId: '2023000002', name: '홍길동', role: 'USER', emailVerified: true } }))
}

// "The tour does not start": wait out more than the auto-start's three 300 ms polls and see that
// no tour dialog appears. Bounded, and it waits on the dialog itself rather than on a bare timer.
const neverAppears = async (page, ms = 2500) => {
  const appeared = await tour(page).waitFor({ state: 'visible', timeout: ms }).then(() => true, () => false)
  expect(appeared).toBe(false)
}
// The home page is "done": the boot intro is gone, the hero's entrance has finished, the footer is there.
const homeSettled = async (page) => {
  await expect(page.getByRole('button', { name: '화면 설정', exact: true })).toBeVisible()
  await page.waitForFunction(() => !document.querySelector('[data-coms-intro]') && !document.documentElement.classList.contains('coms-booted'))
}

const noHorizontalOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

test.describe('starting', () => {
  test('leaves the first guest visit clear and still opens from the footer', async ({ page }) => {
    await mockOptionalApis(page)
    await skipIntro(page)
    await forceAuto(page)
    await page.goto('/')
    await homeSettled(page)
    await neverAppears(page)
    await footerStart(page).click()
    await expect(tour(page)).toBeVisible({ timeout: 10_000 })
    await expect(tour(page)).toContainText("COM's는 이런 동아리예요")
    await expect(tour(page)).toContainText('1 / 7')
    await page.keyboard.press('Escape')
    await expect(tour(page)).toHaveCount(0)
  })

  test('never starts by itself on a deep link', async ({ page }) => {
    await asMember(page)
    await skipIntro(page)
    await forceAuto(page)
    await page.goto('/about')
    await homeSettled(page)
    await neverAppears(page)
  })

  test('does not start by itself in an automated browser unless asked to', async ({ page }) => {
    await asMember(page)
    await skipIntro(page)
    await page.goto('/')
    await homeSettled(page)
    await neverAppears(page)
  })

  test('self-start waits while a dialog is open, then starts', async ({ page }) => {
    await asMember(page)
    await skipIntro(page)
    await forceAuto(page)
    // A modal that is there from the first paint, as an open confirmation would be.
    await page.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => {
        const modal = document.createElement('div')
        modal.id = 'fake-modal'
        modal.setAttribute('role', 'dialog')
        modal.setAttribute('aria-modal', 'true')
        modal.setAttribute('aria-label', '확인')
        document.body.appendChild(modal)
      })
    })
    await page.goto('/')
    await homeSettled(page)
    await neverAppears(page)
    await page.evaluate(() => document.getElementById('fake-modal')?.remove())
    await expect(tour(page)).toBeVisible({ timeout: 10_000 })
  })

  test('a reload does not start it again when localStorage cannot be written', async ({ page }) => {
    await asMember(page)
    await skipIntro(page)
    await forceAuto(page)
    await page.addInitScript(() => {
      const setItem = Storage.prototype.setItem
      Storage.prototype.setItem = function (key, value) {
        if (this === window.localStorage && String(key).startsWith('coms.tour.')) throw new Error('QuotaExceededError')
        return setItem.call(this, key, value)
      }
    })
    await page.goto('/')
    await expect(tour(page)).toBeVisible({ timeout: 10_000 })
    await page.keyboard.press('Escape')
    await page.reload()
    await homeSettled(page)
    await neverAppears(page)
  })

  test('the app stays usable when the tour chunk cannot be loaded', async ({ page }) => {
    await mockOptionalApis(page)
    await skipIntro(page)
    await page.route(TOUR_CHUNK, (route) => route.abort())
    await page.goto('/about')
    await footerStart(page).click()
    await neverAppears(page, 1500)
    await expect(page.getByText('문제가 발생했습니다.')).toHaveCount(0)
    await expect(page.locator('#root')).not.toHaveAttribute('inert', '')
    // The rest of the page still answers.
    await page.getByRole('button', { name: '빠른 이동 열기' }).click()
    await expect(page.getByRole('dialog', { name: '빠른 이동' })).toBeVisible()
  })

  test('a failed chunk load does not use up the tour: the next start retries and opens it', async ({ page }) => {
    await mockOptionalApis(page)
    await skipIntro(page)
    let aborted = 0
    await page.route(TOUR_CHUNK, (route) => {
      aborted += 1
      return route.abort()
    })
    await page.goto('/about')
    await footerStart(page).click()
    await neverAppears(page, 1500)
    expect(aborted).toBeGreaterThan(0)
    // The tour was not marked seen by the failed attempt.
    expect(await page.evaluate(() => window.localStorage.getItem('coms.tour.guest.seen:v1'))).toBeNull()
    await page.unroute(TOUR_CHUNK)
    await footerStart(page).click()
    await expect(tour(page)).toBeVisible({ timeout: 10_000 })
    // Now it is seen.
    expect(await page.evaluate(() => window.localStorage.getItem('coms.tour.guest.seen:v1'))).toBe('1')
  })

  test('starts from the footer, and Esc gives focus back to the button', async ({ page }) => {
    await mockOptionalApis(page)
    await skipIntro(page)
    await page.goto('/about')
    const start = footerStart(page)
    await expect(start).toBeVisible()
    // Next to "화면 설정".
    await expect(page.getByRole('button', { name: '화면 설정', exact: true })).toBeVisible()
    await start.focus()
    await start.click()
    await expect(tour(page)).toBeVisible()
    await expect(tour(page)).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(tour(page)).toHaveCount(0)
    await expect(start).toBeFocused()
  })

  test('starts from quick jump', async ({ page }) => {
    await mockOptionalApis(page)
    await skipIntro(page)
    await page.goto('/about')
    await expect(page.getByRole('button', { name: '빠른 이동 열기' })).toBeVisible()
    await page.keyboard.press('Control+k')
    const box = page.getByRole('dialog', { name: '빠른 이동' }).getByRole('combobox', { name: '어디로 갈까요?' })
    await box.fill('튜토리얼')
    await box.press('Enter')
    await expect(page.getByRole('dialog', { name: '빠른 이동' })).toHaveCount(0)
    await expect(tour(page)).toBeVisible()
    await expect(page).toHaveURL(/\/about$/)
  })

  test('a start asked for while auth is still loading opens the member tour', async ({ page }) => {
    await asMember(page)
    await skipIntro(page)
    await signInHint(page)
    await page.route('**/api/auth/me', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500))
      await route.fulfill({ json: { id: 5, studentId: '2023000002', name: '홍길동', role: 'USER', emailVerified: true } })
    })
    await page.goto('/about')
    await footerStart(page).click()
    await expect(tour(page)).toContainText('공지사항', { timeout: 8000 })
    await expect(tour(page)).toContainText('1 / 9')
  })

  test('waits while quick jump is open, then starts', async ({ page }) => {
    await mockOptionalApis(page)
    await skipIntro(page)
    await page.goto('/about')
    await expect(page.getByRole('button', { name: '빠른 이동 열기' })).toBeVisible()
    await page.keyboard.press('Control+k')
    await expect(page.getByRole('dialog', { name: '빠른 이동' })).toBeVisible()
    await page.evaluate(() => window.dispatchEvent(new Event('coms:start-tour')))
    await neverAppears(page, 1000)
    await page.keyboard.press('Escape')
    await expect(tour(page)).toBeVisible()
  })
})

test.describe('navigation', () => {
  test('Back closes the tour, lifts the inert page and does not scroll the new page', async ({ page }) => {
    await asMember(page)
    await skipIntro(page)
    await page.goto('/about')
    await page.locator('[data-tour="nav-club"]').click()
    await page.locator('#nav-panel').getByRole('button', { name: /^프로젝트/ }).click()
    await expect(page).toHaveURL(/\/projects$/)
    await footerStart(page).click()
    await expect(tour(page)).toBeVisible()
    // The footer step scrolls the page down.
    for (let i = 0; i < 6; i += 1) await page.keyboard.press('ArrowRight')
    await expect(page.getByRole('button', { name: '화면 설정', exact: true })).toBeInViewport()
    await page.goBack()
    await expect(page).toHaveURL(/\/about$/)
    await expect(tour(page)).toHaveCount(0)
    await expect(page.locator('#root')).not.toHaveAttribute('inert', '')
    // The new page is at the top, not at the old page's offset.
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(50)
  })
})

test.describe('guest tour', () => {
  test.beforeEach(async ({ page }) => {
    await mockOptionalApis(page)
    await skipIntro(page)
    await page.goto('/about')
    await footerStart(page).click()
    await expect(tour(page)).toBeVisible()
  })

  test('steps with the buttons and the arrow keys, and finishes with 완료', async ({ page }) => {
    const card = tour(page)
    const spot = page.locator('.coms-tour-spot')
    await expect(card).toHaveAccessibleName("COM's는 이런 동아리예요")
    await expect(card).toHaveAttribute('aria-modal', 'true')
    await readyTour(page)
    await expect(page.getByRole('button', { name: '이전' })).toBeDisabled()
    // The real dropdown is open and the spotlight points to its actual About entry.
    await expect(page.locator('#nav-panel')).toBeVisible()
    await expect(spot).not.toHaveClass(/is-none/)
    const about = await entry(page, 'club', '/about').boundingBox()
    const lit = await spot.boundingBox()
    expect(Math.abs(lit.x + lit.width / 2 - (about.x + about.width / 2))).toBeLessThan(2)

    await page.getByRole('button', { name: '다음' }).click()
    await expect(card).toContainText('2 / 7')
    await expect(page.getByRole('status').filter({ hasText: /^2 \/ 7 · / })).toHaveCount(1)
    await page.keyboard.press('ArrowRight')
    await expect(card).toContainText('읽고, 풀고, 만들어 봐요')
    await readyTour(page)
    await expect(entry(page, 'learn', '/study')).toBeInViewport()
    await expect(entry(page, 'learn', '/lab/')).toBeInViewport()
    await page.keyboard.press('ArrowLeft')
    await expect(card).toContainText('2 / 7')
    await page.getByRole('button', { name: '이전' }).click()
    await expect(card).toContainText('1 / 7')
    // Focus stays in the card even though 이전 has just been disabled.
    await expect(card.locator(':focus')).toHaveCount(1)

    for (let i = 0; i < 6; i += 1) await page.keyboard.press('ArrowRight')
    await expect(card).toContainText('7 / 7')
    await readyTour(page)
    await expect(card).toContainText('이미 동아리원이라면')
    await expect(page.getByRole('button', { name: '건너뛰기' })).toBeVisible()
    await page.getByRole('button', { name: '완료' }).click()
    await expect(card).toHaveCount(0)
    await expect(page.locator('#nav-panel, #coms-ask-panel')).toHaveCount(0)
  })

  test('건너뛰기 ends it; a click on the dimmed page does not', async ({ page }) => {
    await page.mouse.click(8, 500)
    await expect(tour(page)).toBeVisible()
    await page.getByRole('button', { name: '다음' }).click()
    await page.getByRole('button', { name: '건너뛰기' }).click()
    await expect(tour(page)).toHaveCount(0)
    // The page under it works again.
    await expect(page.getByRole('button', { name: '빠른 이동 열기' })).toBeEnabled()
  })

  test('Tab stays inside the card and the page is inert', async ({ page }) => {
    await expect(page.locator('#root')).toHaveAttribute('inert', '')
    for (let i = 0; i < 6; i += 1) await page.keyboard.press('Tab')
    await expect(tour(page).locator(':focus')).toHaveCount(1)
    await page.keyboard.press('Escape')
    await expect(page.locator('#root')).not.toHaveAttribute('inert', '')
  })

  test('shows the real FAQ on desktop without sending mail and cleans it up on skip', async ({ page }) => {
    let sent = 0
    page.on('request', (request) => { if (request.method() === 'POST' && request.url().endsWith('/api/ask')) sent++ })
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight')
    await expect(tour(page)).toHaveAccessibleName('질문하기')
    await readyTour(page)
    await expect(page.locator('#nav-panel')).toHaveCount(0)
    const panel = page.locator('#coms-ask-panel')
    await expect(panel).toBeVisible()
    await expect(panel.locator('.coms-ask-faq button')).toHaveCount(3)
    await expect(page.locator('.coms-ask-backdrop[data-tour-preview="true"]')).toHaveAttribute('inert', '')
    await expect.poll(() => tour(page).evaluate((modal) => modal.contains(document.activeElement))).toBe(true)
    await tour(page).getByRole('button', { name: '건너뛰기' }).click()
    await expect(panel).toHaveCount(0)
    expect(sent).toBe(0)
    await page.getByRole('button', { name: '질문하기', exact: true }).click()
    await expect(page.getByRole('dialog', { name: "COM's 질문하기" })).toBeVisible()
  })

  test('opens the real phone menu after a desktop tour is resized', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await readyTour(page)
    await expect(page.locator('.coms-tour')).toHaveAttribute('data-tour-profile', 'desktop')
    await expect(page.locator('#nav-panel')).toHaveCount(0)
    await expect(page.locator('#mobile-menu')).toBeVisible()
    await expect(entry(page, 'club', '/about')).toBeInViewport()
    await page.keyboard.press('Escape')
    await expect(page.locator('#mobile-menu')).toHaveCount(0)
  })

  test('no horizontal overflow on any step', async ({ page }) => {
    for (let i = 0; i < 7; i += 1) {
      await readyTour(page)
      expect(await noHorizontalOverflow(page)).toBeLessThanOrEqual(1)
      const box = await tour(page).boundingBox()
      const view = page.viewportSize()
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(view.width)
      expect(box.y).toBeGreaterThanOrEqual(0)
      expect(box.y + box.height).toBeLessThanOrEqual(view.height)
      if (i < 6) await page.keyboard.press('ArrowRight')
    }
  })
})

test.describe('member tour', () => {
  test('starts by itself after login even if the guest tour was seen, and ends on account settings', async ({ page }) => {
    await asMember(page)
    await skipIntro(page)
    await forceAuto(page)
    await page.addInitScript(() => window.localStorage.setItem('coms.tour.guest.seen:v1', '1'))
    await page.goto('/')
    const card = tour(page)
    await expect(card).toBeVisible({ timeout: 10_000 })
    await expect(card).toContainText('공지사항')
    await expect(card).toContainText('1 / 9')

    const titles = []
    for (let i = 0; i < 9; i += 1) {
      await readyTour(page)
      titles.push(await card.locator('.coms-tour-title').innerText())
      if (i < 8) await page.keyboard.press('ArrowRight')
    }
    expect(titles).toEqual(['공지사항', '커뮤니티', '자료실', '활동 기록과 일정', '푼 문제가 쌓여요', 'Lab', '화면 설정', '질문하기', '계정 설정'])
    // The last step points at the account button and offers 완료.
    await expect(page.locator('.coms-tour-spot')).not.toHaveClass(/is-none/)
    await page.getByRole('button', { name: '완료' }).click()
    await expect(card).toHaveCount(0)

    // Seen as a member now: not again.
    await page.reload()
    await homeSettled(page)
    await neverAppears(page)
  })

  test('the footer step scrolls "화면 설정" into view and lights it', async ({ page }) => {
    await asMember(page)
    await skipIntro(page)
    await page.goto('/about')
    await footerStart(page).click()
    const card = tour(page)
    await expect(card).toBeVisible()
    await readyTour(page)
    for (let i = 0; i < 6; i += 1) await page.keyboard.press('ArrowRight')
    await expect(card).toContainText('화면 설정')
    const trigger = page.getByRole('button', { name: '화면 설정', exact: true })
    await expect(trigger).toBeInViewport()
    await expect.poll(async () => {
      const [lit, target] = await Promise.all([page.locator('.coms-tour-spot').boundingBox(), trigger.boundingBox()])
      return Math.abs(lit.y + lit.height / 2 - (target.y + target.height / 2))
    }).toBeLessThan(3)
  })
})

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('keeps every action fully visible when returning visitors have frequent links', async ({ page }) => {
    await mockOptionalApis(page)
    await skipIntro(page)
    await page.addInitScript(() => localStorage.setItem('kwcoms-nav-visits:v1', JSON.stringify({ '/about': 3 })))
    await page.goto('/about')
    await footerStart(page).click()
    await readyTour(page)
    await expect(page.locator('#mobile-menu [aria-labelledby="nav-m-frequent"]')).toBeVisible()
    const card = tour(page)
    for (const action of await card.getByRole('button').all()) {
      await expect(action).toBeInViewport({ ratio: 1 })
    }
    expect(await card.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(1)
    await card.getByRole('button', { name: '다음' }).click()
    await expect(card).toContainText('스터디 자료와 회로 Lab')
  })

  test('keeps each tutorial action usable on a narrow, short phone', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    await mockOptionalApis(page)
    await skipIntro(page)
    await page.goto('/about')
    await footerStart(page).click()
    const card = tour(page)
    for (let step = 0; step < 6; step += 1) {
      await readyTour(page)
      const actions = card.locator('.coms-tour-actions')
      await expect(actions).toBeInViewport({ ratio: 1 })
      for (const button of await actions.getByRole('button').all()) await expect(button).toBeInViewport({ ratio: 1 })
      if (step < 5) await actions.getByRole('button', { name: '다음' }).click()
    }
    await card.getByRole('button', { name: '완료' }).click()
    await expect(card).toHaveCount(0)
  })

  test('opens from the mobile menu and follows visible phone controls without overflow', async ({ page }) => {
    await mockOptionalApis(page)
    await skipIntro(page)
    await page.goto('/about')
    await page.getByRole('button', { name: '메뉴 열기' }).click()
    await page.locator('#mobile-menu').getByRole('button', { name: /튜토리얼 시작/ }).click()
    const card = tour(page)
    await expect(card).toBeVisible()
    await readyTour(page)
    await expect(page.locator('#mobile-menu')).toBeVisible()
    await expect(page.locator('.coms-tour')).toHaveAttribute('data-tour-profile', 'mobile')
    await expect(card).toContainText('메뉴와 빠른 이동')
    await expect(page.locator('.coms-tour-spot')).not.toHaveClass(/is-none/)
    const titles = []
    for (let i = 0; i < 6; i += 1) {
      await readyTour(page)
      titles.push(await card.locator('.coms-tour-title').innerText())
      expect(await noHorizontalOverflow(page)).toBeLessThanOrEqual(1)
      const box = await card.boundingBox()
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(390)
      expect(box.y + box.height).toBeLessThanOrEqual(844)
      if (i === 4) {
        await expect(page.locator('.coms-tour')).toHaveAttribute('data-tour-step', 'questions')
        await expect(page.locator('#mobile-menu')).toHaveCount(0)
        await expect(page.locator('#coms-ask-panel')).toBeVisible()
        await expect(page.locator('#coms-ask-panel .coms-ask-faq button')).toHaveCount(3)
        await expect(page.locator('.coms-tour-spot')).not.toHaveClass(/is-none/)
      }
      if (i === 1) {
        await expect(entry(page, 'learn', '/study')).toBeInViewport()
        await expect(entry(page, 'learn', '/lab/')).toBeInViewport()
        for (const path of ['/study', '/lab/']) {
          expect(await entry(page, 'learn', path).evaluate((el) => {
            const row = el.getBoundingClientRect()
            const scrollport = el.closest('#mobile-menu').getBoundingClientRect()
            return row.top >= scrollport.top - 1 && row.bottom <= scrollport.bottom + 1
          }), 'the real menu rows are not clipped inside their scrollport').toBe(true)
        }
      }
      if (i === 2) await expect(entry(page, 'tools', '/apps')).toBeInViewport()
      if (i === 5) await expect(page.locator('#mobile-menu [data-tour="login"]')).toBeInViewport()
      if (i < 5) await card.getByRole('button', { name: '다음' }).click()
    }
    expect(titles).toEqual(['메뉴와 빠른 이동', '스터디 자료와 회로 Lab', '부원들의 작품', '내 화면 꾸미기', '질문하기', '동아리원으로 시작하기'])
    await page.getByRole('button', { name: '완료' }).click()
    await expect(card).toHaveCount(0)
    await expect(page.locator('#mobile-menu, #coms-ask-panel')).toHaveCount(0)
  })

  test('the member footer step stays on screen at 390px', async ({ page }) => {
    await asMember(page)
    await skipIntro(page)
    await page.goto('/about')
    await footerStart(page).scrollIntoViewIfNeeded()
    await footerStart(page).click()
    const card = tour(page)
    for (let i = 0; i < 3; i += 1) await page.getByRole('button', { name: '다음' }).click()
    await expect(card).toContainText('내 화면 꾸미기')
    await readyTour(page)
    await expect(page.getByRole('button', { name: '화면 설정', exact: true })).toBeInViewport()
    const box = await card.boundingBox()
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(390)
    expect(await noHorizontalOverflow(page)).toBeLessThanOrEqual(1)
  })

  for (const viewport of [{ width: 320, height: 568 }, { width: 640, height: 320 }]) {
    test(`keeps all six phone steps and controls reachable at ${viewport.width}x${viewport.height}`, async ({ page }) => {
      await page.setViewportSize(viewport)
      await mockOptionalApis(page)
      await skipIntro(page)
      await page.goto('/about')
      await footerStart(page).click()
      const card = tour(page)
      for (let i = 0; i < 6; i += 1) {
        await expect(card).toContainText(`${i + 1} / 6`)
        await readyTour(page)
        const box = await card.boundingBox()
        const view = await page.evaluate(() => {
          const vv = window.visualViewport
          return { left: vv?.offsetLeft ?? 0, top: vv?.offsetTop ?? 0,
            width: vv?.width ?? innerWidth, height: vv?.height ?? innerHeight }
        })
        expect(box.x).toBeGreaterThanOrEqual(view.left - 1)
        expect(box.x + box.width).toBeLessThanOrEqual(view.left + view.width + 1)
        expect(box.y).toBeGreaterThanOrEqual(view.top - 1)
        expect(box.y + box.height).toBeLessThanOrEqual(view.top + view.height + 1)
        expect(await noHorizontalOverflow(page)).toBeLessThanOrEqual(1)
        if (i === 4) {
          const spot = await page.locator('.coms-tour-spot').boundingBox()
          const separated = box.y + box.height <= spot.y - 13 || box.y >= spot.y + spot.height + 13
            || box.x + box.width <= spot.x - 13 || box.x >= spot.x + spot.width + 13
          expect(separated, 'the actual FAQ panel remains visible beside the card').toBe(true)
          const panel = page.locator('#coms-ask-panel')
          await expect(panel).toBeVisible()
          for (const row of await panel.locator('.coms-ask-faq button').all()) {
            await expect(row).toBeInViewport()
            expect(await row.evaluate((el) => {
              const r = el.getBoundingClientRect()
              const body = el.closest('.coms-ask-body').getBoundingClientRect()
              return r.top >= body.top - 1 && r.bottom <= body.bottom + 1
            }), 'all three FAQ rows are actually visible inside the preview').toBe(true)
          }
        }
        const action = card.getByRole('button', { name: i === 5 ? '완료' : '다음' })
        await action.scrollIntoViewIfNeeded()
        await expect(action).toBeInViewport()
        await action.click()
      }
      await expect(card).toHaveCount(0)
    })
  }

  test('keeps one six-step profile after resizing across the hamburger breakpoint', async ({ page }) => {
    await mockOptionalApis(page)
    await skipIntro(page)
    await page.goto('/about')
    await footerStart(page).click()
    const card = tour(page)
    await expect(card).toContainText('1 / 6')
    await page.setViewportSize({ width: 1280, height: 900 })
    await readyTour(page)
    await expect(page.locator('#mobile-menu')).toHaveCount(0)
    await expect(page.locator('#nav-panel')).toBeVisible()
    await expect(page.locator('.coms-tour')).toHaveAttribute('data-tour-profile', 'mobile')
    await expect(card).toHaveCount(1)
    for (let i = 0; i < 5; i += 1) await card.getByRole('button', { name: '다음' }).click()
    await expect(card).toContainText('6 / 6')
    await page.keyboard.press('Escape')
    await expect(card).toHaveCount(0)
  })
})
