import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { asMember, mockAdminApis, mockOptionalApis, openChapterOf } from './visualSupport.js'

// Only serious/critical findings fail the suite; axe also reports minor/moderate
// issues that we surface in the attachment but do not gate on yet.
const BLOCKING_IMPACTS = ['serious', 'critical']

// The route entrance (.coms-page-enter) animates opacity; if axe
// scans mid-fade it measures semi-transparent text against the backdrop and
// reports bogus color-contrast violations. The app disables the fade under
// prefers-reduced-motion, so run the scans in that mode for determinism.
test.use({ reducedMotion: 'reduce' })

test.describe('first-visit intro', () => {
  test.use({ reducedMotion: 'no-preference' })

  test('visible skip control is available to assistive technology', async ({ page }) => {
    await mockAdminApis(page)
    await page.addInitScript(() => localStorage.setItem('kwcoms-intro-style:v1', 'cinematic'))
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    const skip = page.getByRole('button', { name: /skip/i })
    await expect(skip).toBeVisible()
    await skip.click()
    await expect(skip).toBeHidden()
  })
})

const samplePost = {
  id: 77,
  title: '접근성 점검 게시글',
  content: '접근성 스캔을 위한 본문입니다.',
  category: 'GENERAL',
  authorName: '작성자',
  authorDisplayName: '작성자',
  authorProfileId: 'k7m2xq9p4d',
  authorAdmin: false,
  editable: true,
  createdAt: '2026-06-22T01:00:00',
  updatedAt: null,
  viewCount: 3,
  upvotes: 0,
  downvotes: 0,
  myVote: 0,
  commentCount: 0,
}

async function mockCommunity(page) {
  await page.route('**/api/community/posts{,?*}', (route) => {
    if (route.request().method() === 'GET') {
      return route.fulfill({ status: 200, json: [samplePost] })
    }
    return route.fallback()
  })
  await page.route('**/api/community/posts/77', (route) => route.fulfill({ status: 200, json: samplePost }))
  await page.route('**/api/community/posts/77/comments', (route) => route.fulfill({ status: 200, json: [] }))
}

async function assertNoSeriousViolations(page, scope) {
  const builder = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa'])
  const results = await (scope ? builder.include(scope) : builder).analyze()
  const blocking = results.violations.filter((violation) => BLOCKING_IMPACTS.includes(violation.impact))
  const summary = blocking.map((violation) => `${violation.id} (${violation.impact}): ${violation.nodes.length} node(s)`)
  expect(blocking, summary.join('\n')).toEqual([])
}

test('the works on the home have no serious or critical accessibility violations', async ({ page }) => {
  await mockOptionalApis(page)
  await page.route('**/api/club-projects', (route) => route.fulfill({ json: Array.from({ length: 9 }, (_, i) => ({ id: i + 1, title: `작품 ${i + 1}`, madeBy: '부원', linkUrl: 'https://example.com', images: [{ id: i + 1, url: `/api/club-projects/${i + 1}/images/${i + 1}` }] })) }))
  await page.route('**/api/club-projects/*/images/*', (route) => route.fulfill({ path: 'public/og-image.jpg', contentType: 'image/jpeg' }))
  for (const [width, scope] of [[1280, '.works-wall'], [390, '.works-row']]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/')
    await expect(page.locator(`${scope} img`).first()).toHaveJSProperty('complete', true)
    await assertNoSeriousViolations(page, '.compact-home')
  }
})

test('home page has no serious or critical accessibility violations', async ({ page }) => {
  await mockAdminApis(page)
  await page.goto('/')
  await expect(page.locator('body')).toContainText("KW COM's")
  await expect(page.getByRole('heading', { level: 1, name: "COM's" })).toBeVisible()
  // The lower home sections lazy-mount as they scroll into view; axe scanning
  // while a section is mid-mount reads its not-yet-revealed (transparent) text
  // as bogus color-contrast violations. Walk the page to mount everything and
  // let it settle before analyzing.
  await page.evaluate(async () => {
    for (let y = 0; y <= document.body.scrollHeight; y += 800) {
      window.scrollTo(0, y)
      await new Promise((resolve) => setTimeout(resolve, 60))
    }
    window.scrollTo(0, 0)
  })
  await page.waitForTimeout(700)
  await assertNoSeriousViolations(page)
})

for (const mode of ['light', 'dark']) {
  test(`external schedule status and extra filters are accessible in ${mode}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await mockOptionalApis(page)
    await page.addInitScript(value => localStorage.setItem('kwcoms-theme-mode:v2', value), mode)
    await page.route('**/api/opportunities', route => route.fulfill({ json: [{
      id: 9, title: '예시 코딩 대회', category: 'CONTEST', sourceName: '공식 출처',
      region: 'DOMESTIC', mode: 'ONLINE', sourceUrl: 'https://example.com/event',
      publishedAt: '2026-12-06T01:00:00Z', applicationEnd: '2099-11-30', eventStart: '2099-12-10',
    }] }))
    await page.goto('/opportunities?sort=newest')
    await expect(page.getByLabel('일정 상태').getByText('신청 중', { exact: false })).toBeVisible()
    await page.getByRole('button', { name: /^조건/ }).click()
    await page.getByText('추가 필터', { exact: true }).click()
    await expect(page.getByRole('combobox', { name: '지역' })).toBeVisible()
    await assertNoSeriousViolations(page, 'main')
  })
}

for (const button of ['동아리', '배움', '멤버']) {
  test(`desktop ${button} group opens the sitemap panel with navigation semantics and closes with Escape`, async ({ page }) => {
    await mockAdminApis(page)
    await page.goto('/')
    const toggle = page.getByRole('button', { name: button, exact: true })
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    const navigation = page.getByRole('navigation', { name: '전체 메뉴' })
    await expect(navigation).toBeVisible()
    await assertNoSeriousViolations(page)
    await page.keyboard.press('Escape')
    await expect(navigation).toBeHidden()
    await expect(toggle).toBeFocused()
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  })
}

test.describe('mobile navigation', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('open menu is accessible and Escape restores focus', async ({ page }) => {
    await mockOptionalApis(page)
    await page.goto('/')
    const toggle = page.getByRole('button', { name: '메뉴 열기' })
    await toggle.click()
    const navigation = page.getByRole('navigation', { name: '모바일 메뉴' })
    await expect(navigation).toBeVisible()
    await assertNoSeriousViolations(page)
    await page.keyboard.press('Escape')
    await expect(navigation).toBeHidden()
    await expect(page.getByRole('button', { name: '메뉴 열기' })).toBeFocused()
  })

  test('login form has no serious or critical accessibility violations', async ({ page }) => {
    await mockOptionalApis(page)
    await page.goto('/login')
    await expect(page.getByRole('heading', { name: '로그인' })).toBeVisible()
    await assertNoSeriousViolations(page)
  })

  test('a login error is announced once and tied to the fields it is about', async ({ page }) => {
    await mockOptionalApis(page)
    await page.route('**/api/auth/login', (route) => route.fulfill({ status: 401, json: { message: '학번 또는 비밀번호가 올바르지 않습니다.' } }))
    await page.goto('/login')
    const identifier = page.getByLabel('학번 또는 이메일')
    const password = page.getByLabel('비밀번호', { exact: true })
    await expect(identifier).not.toHaveAttribute('aria-invalid', 'true')
    await identifier.fill('2026000001')
    await password.fill('wrong-password-1!')
    await page.getByRole('button', { name: '로그인', exact: true }).click()
    const alert = page.getByRole('alert').filter({ hasText: '올바르지 않습니다' })
    await expect(alert).toHaveCount(1)
    await expect(alert).toHaveAttribute('id', 'login-error')
    for (const field of [identifier, password]) {
      await expect(field).toHaveAttribute('aria-invalid', 'true')
      await expect(field).toHaveAttribute('aria-describedby', 'login-error')
    }
    // One live region says it; the fields only point at it.
    await expect(page.locator('[aria-live="assertive"], [aria-live="polite"]').filter({ hasText: '올바르지 않습니다' })).toHaveCount(0)
    await assertNoSeriousViolations(page)
  })

  test('the reset form points at the field its error is about', async ({ page }) => {
    await mockOptionalApis(page)
    await page.goto('/login')
    await page.getByRole('button', { name: '비밀번호 찾기' }).click()
    await page.getByRole('button', { name: '인증코드 받기' }).click()
    const email = page.getByLabel('가입 이메일')
    await expect(page.getByRole('alert').filter({ hasText: '가입 이메일을 입력해주세요.' })).toHaveAttribute('id', 'reset-error')
    await expect(email).toHaveAttribute('aria-invalid', 'true')
    await expect(email).toHaveAttribute('aria-describedby', 'reset-error')
  })

  test('the sign-up form flags the one field that failed validation', async ({ page }) => {
    await mockOptionalApis(page)
    await page.goto('/signup')
    await page.getByLabel('학번', { exact: true }).fill('2026123456')
    await page.getByLabel('이름', { exact: true }).fill('홍길동')
    await page.getByRole('button', { name: '회원가입', exact: true }).click()
    const message = page.getByRole('alert').filter({ hasText: '이메일을 입력해주세요.' })
    await expect(message).toHaveAttribute('id', 'signup-error')
    await expect(page.getByLabel('이메일', { exact: true })).toHaveAttribute('aria-describedby', 'signup-error')
    await expect(page.getByLabel('이메일', { exact: true })).toHaveAttribute('aria-invalid', 'true')
    await expect(page.getByLabel('이름', { exact: true })).not.toHaveAttribute('aria-invalid', 'true')
  })
})

test('community list has no serious or critical accessibility violations', async ({ page }) => {
  await mockAdminApis(page)
  await mockCommunity(page)
  await page.goto('/community')
  await expect(page.getByRole('button', { name: '글쓰기' })).toBeVisible()
  await assertNoSeriousViolations(page)
})

test('community post detail has no serious or critical accessibility violations', async ({ page }) => {
  await mockAdminApis(page)
  await mockCommunity(page)
  await page.goto('/community/77')
  await expect(page.getByRole('heading', { name: '접근성 점검 게시글' })).toBeVisible()
  await assertNoSeriousViolations(page)
})

// Tab and Shift+Tab cycle inside the two modal dialogs, Escape closes from any field, and focus returns to the opener.
for (const [name, opener] of [['report dialog', '신고'], ['confirm dialog', '삭제']]) {
  test(`community ${name} traps Tab, closes with Escape and returns focus`, async ({ page }) => {
    await mockAdminApis(page)
    await mockCommunity(page)
    await page.goto('/community/77')
    const trigger = page.getByRole('button', { name: opener, exact: true })
    await expect(trigger).toBeVisible()
    await trigger.click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    const inside = () => dialog.evaluate((element) => element.contains(document.activeElement))
    await expect.poll(inside).toBe(true)
    for (const key of ['Tab', 'Tab', 'Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) {
      await page.keyboard.press(key)
      expect(await inside(), `focus stays in the dialog after ${key}`).toBe(true)
    }
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(trigger).toBeFocused()
  })
}

// The quick-jump dialog with results from more than one kind of place. The titles are made up.
for (const theme of ['dark', 'light']) {
  test(`quick jump dialog has no serious or critical accessibility violations (${theme} theme)`, async ({ page }) => {
    // The site keeps its own theme choice (dark unless one is stored).
    await page.addInitScript((mode) => { window.localStorage.setItem('kwcoms-theme-mode:v2', mode) }, theme)
    await mockAdminApis(page)
    await page.route('**/api/notices', (route) => route.fulfill({ status: 200, json: [{ id: 31, title: '2학기 웹 세미나 일정 안내', content: '', createdAt: '2026-10-08T10:00:00' }] }))
    await page.route('**/api/community/posts{,?*}', (route) => route.fulfill({ status: 200, json: [{ ...samplePost, title: '알고리즘 세미나 후기' }] }))
    await page.route('**/api/files', (route) => route.fulfill({ status: 200, json: [] }))
    await page.route('**/api/meeting-polls', (route) => route.fulfill({ status: 200, json: [] }))
    await page.goto('/about')
    await page.getByRole('button', { name: '빠른 이동 열기' }).click()
    const dialog = page.getByRole('dialog', { name: '빠른 이동' })
    await dialog.getByRole('combobox', { name: '어디로 갈까요?' }).fill('세미나')
    await expect(dialog.getByRole('option')).toHaveCount(3)
    await assertNoSeriousViolations(page)
  })
}

test('admin panel has no serious or critical accessibility violations', async ({ page }) => {
  await mockAdminApis(page)
  await page.goto('/admin')
  await expect(page.getByRole('navigation', { name: '운영 패널 메뉴' })).toBeVisible()
  await expect(page.getByRole('tablist', { name: '자주 쓰는 메뉴' })).toBeVisible()
  await expect(page.getByRole('tablist', { name: '사람' })).toBeVisible()
  await assertNoSeriousViolations(page)
})

// A gathering as whoever opened it sees it: the sign-up form, the bar, the list with answers and
// the management buttons. The people are made up.
for (const viewport of [{ width: 1280, height: 900 }, { width: 320, height: 720 }]) {
  test.describe(`gathering at ${viewport.width}px`, () => {
    test.use({ viewport })

    test('has no serious accessibility violation or horizontal overflow', async ({ page }) => {
      await mockAdminApis(page)
      const gathering = { id: 7, title: '알고리즘 스터디', description: '매주 화요일 저녁, 세미나실', creatorName: '관리자', mine: true, canManage: true, capacity: 8, noteLabel: '하고 싶은 주제', closesAt: '2026-12-01T18:00:00', open: true, full: false, participantCount: 2, joined: true, createdAt: '2026-10-12T10:00:00' }
      await page.route('**/api/gatherings', (route) => route.fulfill({ status: 200, json: [gathering, { ...gathering, id: 6, title: '개강 회식', capacity: null, open: false, joined: false }] }))
      await page.route('**/api/gatherings/7', (route) => route.fulfill({
        status: 200,
        json: {
          gathering,
          participants: [
            { id: 1, name: '관리자', mine: true, note: '그래프', signedUpAt: '2026-10-12T19:05:00' },
            { id: 2, name: '이영희', mine: false, note: 'DP', signedUpAt: '2026-10-12T19:06:00' },
          ],
        },
      }))
      for (const [path, ready] of [['/gatherings', page.getByRole('list', { name: '진행 중인 모임' })], ['/gatherings/7', page.getByRole('list', { name: '신청한 사람' })]]) {
        await page.goto(path)
        await expect(ready).toBeVisible()
        if (path === '/gatherings') {
          const pastToggle = page.getByRole('button', { name: '지난 모임 1개' })
          await expect(pastToggle).toHaveAttribute('aria-expanded', 'false')
          await pastToggle.click()
          await expect(page.getByRole('list', { name: '지난 모임' })).toBeVisible()
        }
        await page.waitForTimeout(500)
        await assertNoSeriousViolations(page)
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
        expect(overflow, `${path} overflows at ${viewport.width}px`).toBeLessThanOrEqual(1)
      }
    })
  })
}

// Attendance with everything on the page: a check open (the code, the countdown) and the summary
// table. The people are made up.
for (const viewport of [{ width: 1280, height: 900 }, { width: 320, height: 720 }]) {
  test.describe(`attendance at ${viewport.width}px`, () => {
    test.use({ viewport })

    test('has no serious accessibility violation or horizontal overflow', async ({ page }) => {
      await mockAdminApis(page)
      await page.route('**/api/attendance/sessions', (route) => route.fulfill({
        status: 200,
        json: [
          { id: 3, title: '웹 세미나 3주차', openedByName: '관리자', openedAt: '2026-10-12T19:00:00', closesAt: '2026-10-12T19:30:00', open: true, remainingSeconds: 900, attendeeCount: 12, attended: false, code: '4821' },
          { id: 2, title: '알고리즘 스터디', openedByName: '관리자', openedAt: '2026-10-05T19:00:00', closesAt: '2026-10-05T19:30:00', open: false, remainingSeconds: 0, attendeeCount: 9, attended: true, code: null },
        ],
      }))
      await page.route('**/api/attendance/summary', (route) => route.fulfill({
        status: 200,
        json: {
          sessions: [
            { id: 3, title: '웹 세미나 3주차', openedAt: '2026-10-12T19:00:00', attendeeCount: 12 },
            { id: 2, title: '알고리즘 스터디', openedAt: '2026-10-05T19:00:00', attendeeCount: 9 },
          ],
          members: [
            { name: '홍길동', count: 2, sessionIds: [2, 3] },
            { name: '김철수', count: 1, sessionIds: [3] },
          ],
        },
      }))
      await page.goto('/attendance')
      await expect(page.getByLabel('출석 코드 4 8 2 1')).toBeVisible()
      await page.getByRole('button', { name: '현황 보기' }).click()
      await expect(page.getByRole('region', { name: '출석 현황' }).getByRole('row')).toHaveCount(3)
      await page.waitForTimeout(500)
      await assertNoSeriousViolations(page)
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      expect(overflow, `/attendance overflows at ${viewport.width}px`).toBeLessThanOrEqual(1)
    })
  })
}

const publicRoutes = ['/about', '/activities', '/projects', '/apps', '/sponsors', '/recruit', '/recruit-notice', '/login', '/signup']

for (const viewport of [{ width: 1280, height: 900 }, { width: 320, height: 720 }]) {
  test.describe(`public routes at ${viewport.width}px`, () => {
    test.use({ viewport })

    for (const route of publicRoutes) {
      test(`${route} has no serious accessibility violation or horizontal overflow`, async ({ page }) => {
        await mockOptionalApis(page)
        await page.goto(route)
        await expect(page.locator('#main-content')).toBeVisible()
        await expect.poll(() => page.locator('#main-content').innerText()).not.toBe('')
        // Detail pages fade in after navigation; scan at full opacity to avoid transient contrast readings.
        await page.waitForTimeout(500)
        await assertNoSeriousViolations(page)
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
        expect(overflow, `${route} overflows at ${viewport.width}px`).toBeLessThanOrEqual(1)
      })
    }
  })
}

// The draw page with a result on it, at both widths. The people are made up.
for (const viewport of [{ width: 1280, height: 900 }, { width: 320, height: 720 }]) {
  test.describe(`draw page at ${viewport.width}px`, () => {
    test.use({ viewport })

    test('has no serious accessibility violation or horizontal overflow', async ({ page }) => {
      await mockOptionalApis(page)
      await page.goto('/draw')
      await page.getByRole('textbox', { name: /^이름/ }).fill('홍길동\n김철수\n이영희\n박민수\n최가람')
      await page.getByRole('button', { name: '섞어서 나누기' }).click()
      await expect(page.getByRole('list', { name: '조 편성 결과' }).locator('> li')).toHaveCount(2)
      await page.waitForTimeout(500)
      await assertNoSeriousViolations(page)
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      expect(overflow, `/draw overflows at ${viewport.width}px`).toBeLessThanOrEqual(1)
    })
  })
}

test('guest members-only guide, public resources, and study page have no serious accessibility violations', async ({ page }) => {
  await mockOptionalApis(page)
  // /notices now shows guests the public notices, so the members-only guide is checked on a page that is still gated.
  await page.goto('/study/algorithms/battles')
  await expect(page.locator('[data-members-gate]')).toBeVisible()
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
  await assertNoSeriousViolations(page)
  await page.route('**/api/notices', (route) => route.fulfill({ json: [{ id: 4, title: '접근성 점검용 공개 공지', content: '안내', category: 'GENERAL', publicVisible: true, author: "COM's 운영진", createdAt: '2026-11-01T10:00:00' }] }))
  await page.goto('/notices')
  await expect(page.getByRole('button', { name: /접근성 점검용 공개 공지 COM's 운영진/ })).toBeVisible()
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
  await assertNoSeriousViolations(page)
  await page.route('**/api/files', (route) => route.fulfill({ json: [] }))
  await page.goto('/resources')
  await expect(page.getByRole('heading', { name: '자료실', exact: true })).toBeVisible()
  await expect(page.locator('[data-members-gate]')).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
  await assertNoSeriousViolations(page)
  await page.goto('/study/c')
  await expect(page.getByRole('list', { name: '목차' })).toBeVisible()
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
  await assertNoSeriousViolations(page)
})

for (const theme of ['dark', 'light']) test(`study page (${theme}) with the playground editor, output and diagnostics has no serious or critical accessibility violations`, async ({ page }) => {
  await page.addInitScript((mode) => { try { localStorage.setItem('kwcoms-theme-mode:v2', mode) } catch { /* storage blocked */ } }, theme)
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/study/api/run', (route) => route.fulfill({
    json: { ok: false, stage: 'compile', stdout: 'a\n', stderr: "Broken.java:3: error: ';' expected", exitCode: null, signal: null, timedOut: false, truncated: true, timeMs: 410,
      diagnostics: [{ line: 3, column: 38, severity: 'error', message: "';' expected", hintKo: '문장 끝에 세미콜론(;)을 붙였는지 확인해 보세요.' }] },
  }))
  await page.goto('/study/java')
  await expect(page.locator('.pg-stage').first()).toBeAttached()
  // Scoped to the playground blocks: the lesson text around them has findings of its own (link contrast on dark).
  await assertNoSeriousViolations(page, '.pg-stage')
  await openChapterOf(page, page.locator('#code-5')) // one chapter is on screen at a time
  await page.locator('#code-5').getByRole('button', { name: /직접 해보기/ }).click()
  await expect(page.locator('#code-5 .cm-editor')).toBeVisible()
  await page.locator('#code-5').getByRole('button', { name: /실행/ }).first().click()
  await expect(page.locator('#code-5 .pg-diag')).toBeVisible()
  await page.locator('#code-5').scrollIntoViewIfNeeded()
  await assertNoSeriousViolations(page, '#code-5')
})

// The study pages are long, mostly static documents: tables and code blocks that scroll sideways must be keyboard
// reachable, and link/chip colours must hold up in both themes.
for (const theme of ['light', 'dark']) {
  for (const viewport of [{ width: 1280, height: 900 }, { width: 320, height: 720 }]) {
    test.describe(`study pages, ${theme} theme at ${viewport.width}px`, () => {
      test.use({ viewport })
      for (const route of ['/study/arduino', '/study/web']) {
        test(`${route} has no serious accessibility violation or horizontal overflow`, async ({ page }) => {
          await page.addInitScript((mode) => localStorage.setItem('kwcoms-theme-mode:v2', mode), theme)
          await mockOptionalApis(page)
          await asMember(page)
          await page.goto(route)
          await expect(page.locator('.study-main')).toBeVisible({ timeout: 15_000 })
          await page.waitForTimeout(600)
          await assertNoSeriousViolations(page)
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
          expect(overflow, `${route} overflows at ${viewport.width}px`).toBeLessThanOrEqual(1)
        })
      }
    })
  }
}
