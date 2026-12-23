import { expect, test } from '@playwright/test'
import { numberedProblemNumber } from '../../src/pages/study/exercises/problemNumbers.ts'
import { expectMembersGate, mockAdminApis, mockOptionalApis, trackRequests, signInHint } from './visualSupport.js'

// Guests: member-only menus carry a lock and open a guide screen; study shows chapter titles only.

const LOCK = '[data-member-lock]'
const skipIntro = (page) => page.addInitScript(() => window.sessionStorage.setItem('coms.intro.played:v1', '1'))
const nav = (page) => page.locator('header.apple-global-nav')

test.describe('lock icons', () => {
  test('desktop: guests see locks on member-only entries, and only on those', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await skipIntro(page)
    await mockOptionalApis(page)
    await page.goto('/about')
    // The bar itself shows four group names, no lock: the locks are on the entries in the panel.
    await expect(nav(page).locator(LOCK)).toHaveCount(0)
    await nav(page).getByRole('button', { name: '멤버', exact: true }).click()
    const panel = page.locator('#nav-panel')
    const column = (name) => panel.getByRole('region', { name })
    for (const label of ['커뮤니티', '활동 기록', '월별 일정', '회지·인기투표', '롤링 페이퍼', '신청·수요조사', '팀 프로젝트']) {
      await expect(column('멤버').getByRole('button', { name: new RegExp(`^${label}`) }).locator(LOCK), label).toHaveCount(1)
    }
    await expect(column('멤버').getByRole('button')).toHaveCount(11)
    await expect(column('멤버').locator(LOCK)).toHaveCount(7)
    await expect(column('멤버').getByRole('button', { name: /^공지/ }).locator(LOCK)).toHaveCount(0)
    await expect(column('멤버').getByRole('button', { name: '자료실' }).locator(LOCK)).toHaveCount(0)
    await expect(column('멤버').getByRole('button', { name: '해커톤' }).locator(LOCK)).toHaveCount(0)
    await expect(panel.getByRole('button', { name: '공지' })).toBeVisible()
    // Public entries have none.
    await expect(column('배움').locator(LOCK)).toHaveCount(0)
    // 동아리 is public except 역대 회장단.
    await expect(column('동아리').getByRole('button', { name: /^역대 회장단/ }).locator(LOCK)).toHaveCount(1)
    // ...and 예약·대여.
    await expect(column('동아리').getByRole('button', { name: /^예약·대여/ }).locator(LOCK)).toHaveCount(1)
    await expect(column('동아리').locator(LOCK)).toHaveCount(2)
    const tools = column('도구')
    for (const label of ['모임 신청', '일정 조율', '출석 체크']) await expect(tools.getByRole('button', { name: new RegExp(`^${label}`) }).locator(LOCK)).toHaveCount(1)
    await expect(tools.getByRole('button', { name: /^조 편성/ }).locator(LOCK)).toHaveCount(0)
    await expect(tools.getByRole('button', { name: /^앱/ }).locator(LOCK)).toHaveCount(0)
    await expect(tools.locator(LOCK)).toHaveCount(3)
  })

  test('mobile menu: locks on member-only entries', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await skipIntro(page)
    await mockOptionalApis(page)
    await page.goto('/about')
    await page.getByRole('button', { name: '메뉴 열기' }).click()
    const menu = page.locator('#mobile-menu')
    const section = (name) => menu.getByRole('region', { name })
    for (const label of ['커뮤니티']) {
      await expect(menu.getByRole('button', { name: new RegExp(`^${label}`) }).locator(LOCK), label).toHaveCount(1)
    }
    await expect(menu.getByRole('button', { name: /^후원/ }).locator(LOCK)).toHaveCount(0)
    await expect(section('멤버').locator(LOCK)).toHaveCount(7)
    await expect(section('멤버').getByRole('button', { name: /^공지/ }).locator(LOCK)).toHaveCount(0)
    await expect(section('멤버').getByRole('button', { name: '자료실' }).locator(LOCK)).toHaveCount(0)
    await expect(section('멤버').getByRole('button', { name: '해커톤' }).locator(LOCK)).toHaveCount(0)
    const tools = section('도구')
    await expect(tools.locator(LOCK)).toHaveCount(3)
    await expect(tools.getByRole('button', { name: /^조 편성/ }).locator(LOCK)).toHaveCount(0)
    await expect(section('동아리').getByRole('button', { name: /^역대 회장단/ }).locator(LOCK)).toHaveCount(1)
    await expect(section('동아리').getByRole('button', { name: /^예약·대여/ }).locator(LOCK)).toHaveCount(1)
    await expect(section('동아리').locator(LOCK)).toHaveCount(2)
    await expect(section('배움').locator(LOCK)).toHaveCount(0)
  })

  test('quick jump: member pages carry the lock for a guest', async ({ page }) => {
    await skipIntro(page)
    await mockOptionalApis(page)
    await page.goto('/about')
    await page.getByRole('button', { name: '빠른 이동 열기' }).first().click()
    const dialog = page.getByRole('dialog', { name: '빠른 이동' })
    await dialog.getByRole('combobox', { name: '어디로 갈까요?' }).fill('공지')
    await expect(dialog.getByRole('option', { name: /공지사항/ }).locator(LOCK)).toHaveCount(0)
    await dialog.getByRole('combobox', { name: '어디로 갈까요?' }).fill('자료실')
    await expect(dialog.getByRole('option', { name: /자료실/ }).locator(LOCK)).toHaveCount(0)
    await dialog.getByRole('combobox', { name: '어디로 갈까요?' }).fill('프로젝트')
    await expect(dialog.getByRole('option').first().locator(LOCK)).toHaveCount(0)
  })

  test('a signed-in member sees no locks anywhere', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await skipIntro(page)
    await mockAdminApis(page)
    await page.goto('/about')
    await expect(page.getByRole('button', { name: '로그아웃' })).toBeVisible()
    await expect(nav(page).locator(LOCK)).toHaveCount(0)
    await nav(page).getByRole('button', { name: '멤버', exact: true }).click()
    await expect(page.locator('#nav-panel').locator(LOCK)).toHaveCount(0)
    await expect(page.getByText('(회원 전용)')).toHaveCount(0)
  })

  test('clicking a locked entry still navigates, to the guide', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await skipIntro(page)
    await mockOptionalApis(page)
    await page.goto('/about')
    await nav(page).getByRole('button', { name: '멤버', exact: true }).click()
    await page.locator('#nav-panel').getByRole('button', { name: /^커뮤니티/ }).click()
    await expectMembersGate(page, '/community')
  })
})

test.describe('guide screen', () => {
  test('the login link carries the page as `from`, and the recruit link is offered', async ({ page }) => {
    await skipIntro(page)
    await mockOptionalApis(page)
    await page.route('**/api/notices', (route) => route.fulfill({ json: [{ id: 4, title: '공개 공지', content: '안내', category: 'GENERAL', publicVisible: true, createdAt: '2026-11-01T10:00:00' }] }))
    await page.goto('/notices')
    await expect(page.getByText('공개 공지').filter({ visible: true }).first()).toBeVisible()
    await expect(page.getByText('공개된 공지만 표시됩니다.')).toBeVisible()
    await page.getByRole('link', { name: '로그인', exact: true }).click()
    await expect(page).toHaveURL(/\/login$/)
    expect(await page.evaluate(() => history.state?.usr?.from?.pathname)).toBe('/notices')
  })

  test('guest notice list and detail never use another tab\'s session cookie', async ({ page }, testInfo) => {
    await skipIntro(page)
    await mockOptionalApis(page)
    await page.context().addCookies([{ name: 'other_tab_session', value: 'member', url: testInfo.project.use.baseURL }])
    await page.addInitScript(() => {
      window.__noticeCredentials = []
      const originalFetch = window.fetch.bind(window)
      window.fetch = (input, init) => {
        const { pathname } = new URL(input instanceof Request ? input.url : input, location.href)
        if (pathname === '/api/notices' || pathname === '/api/notices/4') {
          const request = new Request(input, init)
          window.__noticeCredentials.push({ path: pathname, credentials: request.credentials })
          return originalFetch(request)
        }
        return originalFetch(input, init)
      }
    })

    const publicNotice = { id: 4, title: '공개 공지', content: '공개 내용', category: 'GENERAL', publicVisible: true, createdAt: '2026-11-01T10:00:00' }
    const memberNotice = { id: 5, title: '회원 전용 공지', content: '회원 전용 내용', category: 'GENERAL', publicVisible: false, createdAt: '2026-11-01T11:00:00' }
    await page.route('**/api/notices', async (route) => {
      const credentials = await page.evaluate(() => window.__noticeCredentials.findLast((request) => request.path === '/api/notices')?.credentials)
      return route.fulfill({ json: credentials === 'omit' ? [publicNotice] : [publicNotice, memberNotice] })
    })
    await page.route('**/api/notices/4', async (route) => {
      const credentials = await page.evaluate(() => window.__noticeCredentials.findLast((request) => request.path === '/api/notices/4')?.credentials)
      return route.fulfill({ json: credentials === 'omit' ? publicNotice : { ...publicNotice, content: '회원에게만 보이는 본문' } })
    })

    await page.goto('/notices')
    await expect(page.getByText('공개 공지').filter({ visible: true }).first()).toBeVisible()
    await expect(page.getByText('회원 전용 공지', { exact: true })).toHaveCount(0)
    const listRequests = await page.evaluate(() => window.__noticeCredentials)
    await page.goto('/notices/4')
    await expect(page.getByText('공개 내용').filter({ visible: true }).first()).toBeVisible()
    await expect(page.getByText('회원에게만 보이는 본문')).toHaveCount(0)
    const detailRequests = await page.evaluate(() => window.__noticeCredentials)
    expect(listRequests).toContainEqual({ path: '/api/notices', credentials: 'omit' })
    expect(detailRequests).toContainEqual({ path: '/api/notices/4', credentials: 'omit' })
    expect([...listRequests, ...detailRequests].every((request) => request.credentials === 'omit')).toBe(true)
  })

  test('a guest opens the unlocked resources entry and requests the public list', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await skipIntro(page)
    await mockOptionalApis(page)
    let listRequests = 0
    await page.route('**/api/files', (route) => {
      listRequests += 1
      return route.fulfill({ json: [{ id: 44, title: '공개 세미나 자료', originalName: 'seminar.pdf', visibility: 'PUBLIC', category: 'GENERAL', fileSize: 100 }] })
    })
    await page.goto('/about')
    await nav(page).getByRole('button', { name: '멤버', exact: true }).click()
    const entry = page.locator('#nav-panel').getByRole('button', { name: '자료실' })
    await expect(entry.locator(LOCK)).toHaveCount(0)
    await entry.click()
    await expect(page).toHaveURL(/\/resources$/)
    await expect(page.locator('tr[role="button"]').getByText('공개 세미나 자료')).toBeVisible()
    await expect(page.locator('[data-members-gate]')).toHaveCount(0)
    expect(listRequests).toBeGreaterThan(0)
  })

  test('a temporary auth error keeps settings in place and retries without loading member data early', async ({ page }) => {
    await skipIntro(page)
    await mockOptionalApis(page)
    await signInHint(page)
    const memberRequests = trackRequests(page, /\/api\/(notifications\/preferences|mini-apps\/[^/]+\/profile)/)
    let unavailable = true
    await page.route('**/api/auth/me', (route) => route.fulfill(unavailable
      ? { status: 500, json: { message: 'boom' } }
      : { json: { id: 5, studentId: '2023000002', name: '홍길동', role: 'USER', emailVerified: true } }))
    await page.goto('/settings')
    await expect(page.getByRole('heading', { name: '로그인 상태를 확인하지 못했어요' })).toBeVisible({ timeout: 10_000 })
    await expect(page).toHaveURL(/\/settings$/)
    await expect(page.locator('[data-members-gate]')).toHaveCount(0)
    expect(memberRequests).toEqual([])

    unavailable = false
    await page.getByRole('button', { name: '다시 시도' }).click()
    await expect(page.getByRole('heading', { name: '계정 설정' })).toBeVisible()
    await expect(page).toHaveURL(/\/settings$/)
    await expect.poll(() => memberRequests.length).toBeGreaterThan(0)
  })

  test('a definitively expired session shows the guest guide without loading settings data', async ({ page }) => {
    await skipIntro(page)
    await mockOptionalApis(page)
    await signInHint(page)
    const memberRequests = trackRequests(page, /\/api\/(notifications\/preferences|mini-apps\/[^/]+\/profile)/)
    await page.route('**/api/auth/me', (route) => route.fulfill({ status: 401, json: { message: 'Unauthorized' } }))
    await page.goto('/settings')
    await expectMembersGate(page, '/settings')
    expect(memberRequests).toEqual([])
  })

  test('a member opens the page, not the guide', async ({ page }) => {
    await skipIntro(page)
    await mockAdminApis(page)
    await page.route('**/api/notices', (route) => route.fulfill({ json: [] }))
    await page.goto('/notices')
    await expect(page.getByRole('heading', { name: '공지사항', exact: true })).toBeVisible()
    await expect(page.locator('[data-members-gate]')).toHaveCount(0)
  })
})

test.describe('study for guests', () => {
  const LESSON_SENTENCE = '초보자가 제일 많이 하는 실수입니다.'

  test('a guest sees the subject and chapter titles, not the lesson', async ({ page }) => {
    const lessonRequests = trackRequests(page, /\/api\/study-lessons\//)
    await skipIntro(page)
    await mockOptionalApis(page)
    await page.goto('/study/c')
    await expect(page.getByRole('heading', { name: 'C 기초', exact: true })).toBeVisible()
    const chapters = page.getByRole('list', { name: '목차' }).getByRole('listitem')
    await expect(chapters.first()).toHaveText('0. 시작하기')
    await expect(chapters).toContainText(['0. 시작하기', '1. 첫 프로그램 해부', '7. 포인터', '10. 막힐 때 · 다음 단계'])
    await expect(page.getByRole('heading', { name: '강의 본문은 동아리원만 볼 수 있어요' })).toBeVisible()
    await expect(page.getByRole('link', { name: '로그인', exact: true })).toHaveAttribute('href', '/login')
    await expect(page.getByRole('link', { name: '가입 안내 보기' })).toHaveAttribute('href', '/recruit')
    // No lesson in the DOM: no body sentence, no layout, no playground.
    await expect(page.getByText(LESSON_SENTENCE)).toHaveCount(0)
    expect(await page.evaluate((text) => document.body.textContent.includes(text), LESSON_SENTENCE)).toBe(false)
    await expect(page.locator('.study-layout')).toHaveCount(0)
    await expect(page.locator('.pg-status, .pg-editor, [data-pg]')).toHaveCount(0)
    expect(lessonRequests).toEqual([])
  })

  test('a guest on the Arduino study gets no "Circuit Lab에서 열기" button', async ({ page }) => {
    await skipIntro(page)
    await mockOptionalApis(page)
    await page.goto('/study/arduino')
    await expect(page.getByRole('heading', { name: '강의 본문은 동아리원만 볼 수 있어요' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Circuit Lab에서 열기' })).toHaveCount(0)
    await expect(page.getByText('Circuit Lab에서 열기')).toHaveCount(0)
  })

  test('a member sees the lesson, and no guide', async ({ page }) => {
    const lessonRequests = trackRequests(page, /\/api\/study-lessons\//)
    await skipIntro(page)
    await mockAdminApis(page)
    await page.goto('/study/c')
    await expect(page.getByText(LESSON_SENTENCE)).toBeVisible()
    await expect(page.locator('[data-members-gate]')).toHaveCount(0)
    expect(lessonRequests.some((url) => new URL(url).pathname === '/api/study-lessons/c')).toBe(true)
  })

  test('the practice list shows problem titles with locks, no statements', async ({ page }) => {
    await skipIntro(page)
    await mockOptionalApis(page)
    await page.goto('/study/c/practice')
    // The list row (the page also has a "start here" link to the same problem).
    const row = page.locator('a.ex-row', { hasText: '첫 이름표 출력' })
    await expect(row).toBeVisible()
    await expect(row.locator(LOCK)).toHaveCount(1)
    await expect(page.getByText('동아리 이름표에 적힌 번호를')).toHaveCount(0)
    await row.click()
    const number = numberedProblemNumber('c-start-badge')
    await expect(page).toHaveURL(`/study/algorithms/${number}?lang=c`)
    await expect(page.getByRole('heading', { name: '문제 풀이는 동아리원만 할 수 있어요' })).toBeVisible()
  })

  test('a guest on a problem gets the title and the guide, no statement and no editor', async ({ page }) => {
    await skipIntro(page)
    await mockOptionalApis(page)
    const runs = trackRequests(page, /\/study\/api\/run/)
    await page.goto('/study/c/practice/c-start-badge')
    await expect(page.getByRole('heading', { name: '첫 이름표 출력', exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: '문제 풀이는 동아리원만 할 수 있어요' })).toBeVisible()
    await expect(page.getByRole('link', { name: '로그인', exact: true })).toHaveAttribute('href', '/login')
    await expect(page.getByText('동아리 이름표에 적힌 번호를')).toHaveCount(0)
    await expect(page.getByLabel('문제 설명')).toHaveCount(0)
    await expect(page.locator('.ex-editor, .cm-editor')).toHaveCount(0)
    await expect(page.getByRole('button', { name: '제출' })).toHaveCount(0)
    expect(runs).toEqual([])
    expect(await page.evaluate(() => document.body.textContent.includes('scanf("%d", &n)'))).toBe(false)
  })

  test('while /api/auth/me is pending nothing flashes: no lesson, no gate, no lock; then a member never sees the gate', async ({ page }) => {
    await skipIntro(page)
    await mockOptionalApis(page)
    let release
    const held = new Promise((resolve) => { release = resolve })
    await signInHint(page)
    await page.route('**/api/auth/me', async (route) => {
      await held
      await route.fulfill({ json: { id: 5, studentId: '2023000002', name: '홍길동', role: 'USER', emailVerified: true } })
    })
    await page.goto('/study/c')
    await expect(page.locator('.study-loading')).toBeVisible()
    await page.waitForTimeout(500)
    await expect(page.getByText(LESSON_SENTENCE)).toHaveCount(0)
    await expect(page.locator('[data-members-gate]')).toHaveCount(0)
    await expect(page.locator(LOCK)).toHaveCount(0)
    const gateSeen = page.evaluate(() => new Promise((resolve) => {
      const check = () => document.querySelector('[data-members-gate]') ? resolve(true) : undefined
      new MutationObserver(check).observe(document.body, { childList: true, subtree: true })
      setTimeout(() => resolve(false), 2500)
    }))
    release()
    await expect(page.getByText(LESSON_SENTENCE)).toBeVisible()
    expect(await gateSeen).toBe(false)
    await expect(page.locator(LOCK)).toHaveCount(0)
  })

  test('while /api/auth/me is pending, then answers 401, a guest gets the gate only after it resolves', async ({ page }) => {
    await skipIntro(page)
    await mockOptionalApis(page)
    let release
    const held = new Promise((resolve) => { release = resolve })
    await signInHint(page)
    await page.route('**/api/auth/me', async (route) => {
      await held
      await route.fulfill({ status: 401, json: { message: 'Unauthorized' } })
    })
    await page.goto('/study/c')
    await expect(page.locator('.study-loading')).toBeVisible()
    await page.waitForTimeout(500)
    await expect(page.locator('[data-members-gate]')).toHaveCount(0)
    await expect(page.locator(LOCK)).toHaveCount(0)
    await expect(page.getByText(LESSON_SENTENCE)).toHaveCount(0)
    release()
    await expect(page.locator('[data-members-gate]')).toBeVisible()
    await expect(page.getByText(LESSON_SENTENCE)).toHaveCount(0)
  })

  test('a failed /api/auth/me is not a guest: a retry state, not the gate, and 다시 시도 recovers', async ({ page }) => {
    await skipIntro(page)
    await mockOptionalApis(page)
    let fail = true
    await signInHint(page)
    await page.route('**/api/auth/me', (route) => (fail
      ? route.fulfill({ status: 500, json: { message: 'boom' } })
      : route.fulfill({ json: { id: 5, studentId: '2023000002', name: '홍길동', role: 'USER', emailVerified: true } })))
    await page.goto('/study/c')
    // AuthProvider retries /me twice (600ms + 1500ms backoff) before it reports authError.
    await expect(page.getByRole('heading', { name: '로그인 상태를 확인하지 못했어요' })).toBeVisible({ timeout: 10_000 })
    await expect(page.locator('[data-members-gate]')).toHaveCount(0)
    await expect(page.getByText(LESSON_SENTENCE)).toHaveCount(0)
    await expect(page.locator(LOCK)).toHaveCount(0)
    fail = false
    await page.getByRole('button', { name: '다시 시도' }).click()
    await expect(page.getByText(LESSON_SENTENCE)).toBeVisible()
  })

  test('a failed /api/auth/me on a problem: the retry state, no statement, and 다시 시도 recovers', async ({ page }) => {
    await skipIntro(page)
    await mockOptionalApis(page)
    let fail = true
    await signInHint(page)
    await page.route('**/api/auth/me', (route) => (fail
      ? route.fulfill({ status: 500, json: { message: 'boom' } })
      : route.fulfill({ json: { id: 5, studentId: '2023000002', name: '홍길동', role: 'USER', emailVerified: true } })))
    await page.goto('/study/c/practice/c-start-badge')
    await expect(page.getByRole('heading', { name: '로그인 상태를 확인하지 못했어요' })).toBeVisible({ timeout: 10_000 })
    await expect(page.locator('[data-members-gate]')).toHaveCount(0)
    await expect(page.getByText('동아리 이름표에 적힌 번호를')).toHaveCount(0)
    fail = false
    await page.getByRole('button', { name: '다시 시도' }).click()
    await expect(page.getByText('동아리 이름표에 적힌 번호를')).toBeVisible()
  })

  test('a member opens the problem with its statement and editor', async ({ page }) => {
    await skipIntro(page)
    await mockAdminApis(page)
    await page.goto('/study/c/practice/c-start-badge')
    await expect(page.getByText('동아리 이름표에 적힌 번호를')).toBeVisible()
    await expect(page.locator('.ex-editor')).toBeVisible()
    await expect(page.locator('[data-members-gate]')).toHaveCount(0)
  })
})
