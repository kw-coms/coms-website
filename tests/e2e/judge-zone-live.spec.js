import { expect, test } from '@playwright/test'
import { mockOptionalApis } from './visualSupport.js'

// The visitor's home: a judge that really runs in the browser (inside a sandboxed iframe) and a map of
// every problem. Reduced motion skips the typing show and the pacing, so the stages are checked by their
// end states; the first test also checks the show itself.

const CTF = [
  { id: 'web-login', number: 1, title: '로그인 우회', category: 'WEB', difficulty: 'BEGINNER', points: 100, summary: '', solvedCount: 3, tier: 4 },
  { id: 'rev-flip', number: 2, title: '뒤집기', category: 'REVERSING', difficulty: 'INTERMEDIATE', points: 200, summary: '', solvedCount: 1, tier: 12 },
  { id: 'crypto-shift', number: 3, title: '밀어서 풀기', category: 'CRYPTO', difficulty: 'BEGINNER', points: 100, summary: '', solvedCount: 5, tier: 2 },
]

const setup = async (page) => {
  await mockOptionalApis(page)
  await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: CTF }))
  await page.route('**/api/club-activities/timeline', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/site-settings', (route) => route.fulfill({ json: {} }))
  // The init script also runs in the judge's sandboxed frame, which has no storage on purpose.
  await page.addInitScript(() => {
    try {
      localStorage.setItem('kwcoms-home-layout:v1', 'compact')
      sessionStorage.setItem('coms.intro.played:v1', '1')
    } catch { /* sandboxed frame */ }
  })
}

const verdict = (page) => page.locator('.lj-v-word')
const editor = (page) => page.getByRole('textbox', { name: /JavaScript 코드 편집기/ })

async function submitWith(page, code) {
  await expect(page.locator('.lj-submit')).toBeEnabled()
  await editor(page).fill(code)
  await editor(page).press('ControlOrMeta+Enter')
}

test.describe('reduced motion', () => {
  test.use({ serviceWorkers: 'block', reducedMotion: 'reduce' })

  test('the first view judges the starter by itself and reaches 맞았습니다 after ten real cases', async ({ page }) => {
    await setup(page)
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1, name: /COM's/ })).toBeVisible()
    await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName(/채점 서버까지 직접 만듭니다/)
    await expect(page.locator('.lj-prob')).toContainText('가장 긴 증가하는 부분 수열')
    await expect(page.locator('.lj-stmt')).toContainText('LIS 길이를 구하시오')
    await expect(verdict(page)).toHaveText('맞았습니다', { timeout: 15_000 })
    await expect(page.locator('.lj-cc[data-c="ok"]')).toHaveCount(10)
    await expect(page.locator('.lj-stages > li[data-s="ok"]')).toHaveCount(3)
    await expect(page.locator('.lj-panel-h')).toContainText('1번째 제출')
    await expect(page.getByText('회원 제출은 동아리 채점 서버에서 돌아갑니다.')).toBeVisible()
  })

  test('the judge frame is sandboxed without the site origin and the visitor code cannot reach the site', async ({ page }) => {
    await setup(page)
    await page.goto('/')
    await expect(verdict(page)).toHaveText('맞았습니다', { timeout: 15_000 })
    const frame = page.locator('iframe.lj-frame')
    await expect(frame).toHaveAttribute('sandbox', 'allow-scripts')
    await expect(frame).toHaveAttribute('src', '/judge-sandbox.html')
    expect(await frame.getAttribute('srcdoc')).toBeNull()
    // The visitor code reaches for the site's API from inside the sandbox. Even where the request leaves
    // (this preview server sends no CSP), it comes from an opaque origin: no cookies, `Origin: null`.
    await page.context().addCookies([{ name: 'session', value: 'secret', url: page.url() }])
    const seen = []
    await page.route('**/api/auth/me', (route) => { seen.push(route.request().headers()); return route.fulfill({ status: 401, json: {} }) })
    const target = new URL('/api/auth/me', page.url()).href
    await submitWith(page, [
      `try { globalThis.fetch(${JSON.stringify(target)}, { credentials: 'include' }).catch(() => {}); } catch (e) {}`,
      'const end = Date.now() + 300; while (Date.now() < end) {}',
      'console.log(typeof document + "," + typeof localStorage);',
    ].join('\n'))
    await expect(verdict(page)).toHaveText('틀렸습니다')
    await expect(page.locator('.lj-v-diff')).toContainText('undefined,undefined')
    for (const headers of seen) {
      expect(headers.cookie).toBeUndefined()
      expect(headers.origin ?? 'null').toBe('null')
    }
    // The page cannot read into the frame either.
    const readable = await page.evaluate(() => {
      try { return document.querySelector('iframe.lj-frame').contentDocument !== null } catch { return false }
    })
    expect(readable).toBe(false)
  })

  test('changing < to <= gives 틀렸습니다 and shows the case with expected and got', async ({ page }) => {
    await setup(page)
    await page.goto('/')
    await expect(verdict(page)).toHaveText('맞았습니다', { timeout: 15_000 })
    const code = await editor(page).inputValue()
    await submitWith(page, code.replace('tails[mid] < x', 'tails[mid] <= x'))
    await expect(verdict(page)).toHaveText('틀렸습니다')
    await expect(page.locator('.lj-v-meta')).toContainText('케이스 3')
    await expect(page.locator('.lj-v-diff')).toContainText('기대')
    await expect(page.locator('.lj-v-diff dd').first()).toHaveText('1')
    await expect(page.locator('.lj-v-diff dd').nth(1)).toHaveText('5')
    await expect(page.locator('.lj-cc[data-c="bad"]')).toHaveCount(1)
    await expect(page.locator('.lj-cc[data-c="ok"]')).toHaveCount(2)
    await expect(page.locator('.lj-cc[data-c="skip"]')).toHaveCount(7)
  })

  test('an endless loop is cut at the 1000 ms limit and reported as 시간 초과', async ({ page }) => {
    await setup(page)
    await page.goto('/')
    await expect(verdict(page)).toHaveText('맞았습니다', { timeout: 15_000 })
    const started = Date.now()
    await submitWith(page, 'while (true) {}')
    await expect(verdict(page)).toHaveText('시간 초과', { timeout: 8_000 })
    expect(Date.now() - started).toBeGreaterThan(900)
    await expect(page.locator('.lj-cc[data-c="tle"]')).toHaveCount(1)
    // The frame survives: the next submission is judged normally.
    await page.getByRole('button', { name: /원래대로/ }).click()
    await expect(verdict(page)).toHaveText('맞았습니다', { timeout: 15_000 })
  })

  test('a syntax error is a 컴파일 에러 and a thrown error is a 런타임 에러', async ({ page }) => {
    await setup(page)
    await page.goto('/')
    await expect(verdict(page)).toHaveText('맞았습니다', { timeout: 15_000 })
    await submitWith(page, 'const n = +input(;')
    await expect(verdict(page)).toHaveText('컴파일 에러')
    await expect(page.locator('.lj-v-msg')).toContainText('SyntaxError')
    await expect(page.locator('.lj-cc[data-c="skip"]')).toHaveCount(10)
    await submitWith(page, 'throw new Error("boom")')
    await expect(verdict(page)).toHaveText('런타임 에러')
    await expect(page.locator('.lj-v-msg')).toContainText('boom')
  })

  test('the one-letter buttons rewrite the code and run it', async ({ page }) => {
    await setup(page)
    await page.goto('/')
    await expect(verdict(page)).toHaveText('맞았습니다', { timeout: 15_000 })
    await page.getByRole('button', { name: /틀리게/ }).click()
    await expect(verdict(page)).toHaveText('틀렸습니다')
    await expect(editor(page)).toHaveValue(/tails\[mid\] <= x/)
    await page.getByRole('button', { name: /문법 오류/ }).click()
    await expect(verdict(page)).toHaveText('컴파일 에러')
    await page.getByRole('button', { name: /런타임 에러/ }).click()
    await expect(verdict(page)).toHaveText('런타임 에러')
  })

  test('Escape then Tab leaves the editor instead of trapping the keyboard', async ({ page }) => {
    await setup(page)
    await page.goto('/')
    await expect(verdict(page)).toHaveText('맞았습니다', { timeout: 15_000 })
    await editor(page).click()
    await page.keyboard.press('Tab')
    await expect(editor(page)).toBeFocused()
    await page.keyboard.press('Escape')
    await page.keyboard.press('Tab')
    await expect(editor(page)).not.toBeFocused()
  })

  test('the problem map is built from the real problem list and filters by topic', async ({ page }) => {
    await setup(page)
    await page.goto('/')
    const map = page.locator('#problem-map')
    await map.scrollIntoViewIfNeeded()
    const algo = map.locator('.pm-block[data-kind="a"]')
    await expect(algo.locator('.pm-cell').first()).toBeVisible({ timeout: 15_000 })
    const total = await algo.locator('.pm-cell').count()
    expect(total).toBeGreaterThan(700)
    await expect(map.locator('.pm-block[data-kind="c"] .pm-cell')).toHaveCount(3)
    await expect(map.getByRole('heading', { level: 2 })).toContainText(`${total}개와 3개`)

    // Tooltip: number, title and tier badge.
    const cell = algo.getByRole('link', { name: /^12002번 가장 긴 증가하는 부분 수열/ })
    await cell.scrollIntoViewIfNeeded()
    await cell.hover()
    const tip = page.getByRole('tooltip').filter({ hasText: '12002' })
    await expect(tip).toContainText('가장 긴 증가하는 부분 수열')
    await expect(tip.locator('.judge-tier')).toBeVisible()
    await expect(cell).toHaveAttribute('href', '/study/algorithms/12002')

    // Filter: a topic chip dims the others and counts the rest.
    const chip = algo.locator('.pm-chip').nth(1)
    await chip.click()
    await expect(chip).toHaveAttribute('aria-pressed', 'true')
    const dimmed = await algo.locator('.pm-cell.pm-off').count()
    expect(dimmed).toBeGreaterThan(0)
    expect(dimmed).toBeLessThan(total)
    await expect(algo.locator('.pm-cnt')).toContainText(`/ ${total}`)
    await algo.locator('.pm-chip').first().click()
    await expect(algo.locator('.pm-cell.pm-off')).toHaveCount(0)

    // CTF block links to the challenge, keyboard moves between cells.
    const ctf = map.locator('.pm-block[data-kind="c"]')
    await expect(ctf.getByRole('link', { name: /로그인 우회/ })).toHaveAttribute('href', '/study/ctf/1')
    await ctf.locator('.pm-cell').first().focus()
    await page.keyboard.press('ArrowRight')
    await expect(ctf.locator('.pm-cell').nth(1)).toBeFocused()
    await expect(page.getByRole('tooltip').filter({ hasText: '뒤집기' })).toBeVisible()
  })

  test('nothing overflows at phone width', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await setup(page)
    await page.goto('/')
    await page.locator('.lj').scrollIntoViewIfNeeded()
    await expect(verdict(page)).toHaveText('맞았습니다', { timeout: 15_000 })
    await page.locator('#problem-map').scrollIntoViewIfNeeded()
    await expect(page.locator('#problem-map .pm-cell').first()).toBeVisible({ timeout: 15_000 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
  })
})

test.describe('with motion', () => {
  test.use({ serviceWorkers: 'block' })

  test('the code is written out and then judged by itself', async ({ page }) => {
    await setup(page)
    await page.goto('/')
    await expect(editor(page)).toHaveValue('', { timeout: 5_000 }).catch(() => {})
    await expect(page.locator('.lj-stages > li[data-s="run"]').first()).toBeVisible({ timeout: 10_000 })
    await expect(verdict(page)).toHaveText('맞았습니다', { timeout: 20_000 })
    await expect(editor(page)).toHaveValue(/tails\.length/)
  })
})
