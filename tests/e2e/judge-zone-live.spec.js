import { expect, test } from '@playwright/test'
import { asMember, mockOptionalApis } from './visualSupport.js'

// The algorithm hub of a logged-out visitor: a judge that really runs in the browser (inside a sandboxed
// iframe) and a map of every problem; members get neither the demo nor its chunk. Reduced motion skips
// the typing show and the pacing, so the stages are checked by their end states.
const HUB = '/study/algorithms'
// The loaded map, not the same-id stand-in shown while its chunk loads: scrolling to the stand-in fails when it is swapped out mid-action.
const MAP = '#problem-map[aria-labelledby="pm-title"]'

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
    try { sessionStorage.setItem('coms.intro.played:v1', '1') } catch { /* sandboxed frame */ }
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

  test('the map never tilts or rises: no columns, no wave', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await setup(page)
    await page.goto(HUB)
    const block = page.locator('#problem-map .pm-block[data-kind="a"]')
    await expect(block.locator('.pm-cell').first()).toBeAttached({ timeout: 15_000 })
    await expect(block).toHaveAttribute('data-view', 'flat')
    await expect(block.locator('.pm-cell.pm-l4').first()).toHaveCSS('translate', 'none')
    await expect(block.locator('.pm-cell.pm-l4').first()).toHaveCSS('box-shadow', 'none')
  })

  test('the first view judges the starter by itself and reaches 맞았습니다 after ten real cases', async ({ page }) => {
    await setup(page)
    await page.goto(HUB)
    await expect(page.getByRole('heading', { level: 1, name: '알고리즘 문제' })).toBeVisible()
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
    await page.goto(HUB)
    await expect(verdict(page)).toHaveText('맞았습니다', { timeout: 15_000 })
    const frame = page.locator('iframe.lj-frame')
    await expect(frame).toHaveAttribute('sandbox', 'allow-scripts')
    await expect(frame).toHaveAttribute('src', '/judge-sandbox.html')
    expect(await frame.getAttribute('srcdoc')).toBeNull()
    // The sandbox page carries the production policy here too (vite dev and preview send the nginx headers).
    const policy = await page.request.get('/judge-sandbox.html')
    expect(policy.headers()['content-security-policy']).toMatch(/^sandbox allow-scripts;.*connect-src 'none'/)
    expect(policy.headers()['x-content-type-options']).toBe('nosniff')
    // The visitor code reaches for the site's API from inside the sandbox. Under that policy the request never
    // leaves; should it ever, it would come from an opaque origin: no cookies, `Origin: null`.
    await page.context().addCookies([{ name: 'session', value: 'secret', url: page.url() }])
    const seen = []
    await page.route('**/api/auth/me', (route) => { seen.push(route.request().headers()); return route.fulfill({ status: 401, json: {} }) })
    const target = new URL('/api/auth/me', page.url()).href
    await submitWith(page, [
      `try { globalThis.fetch(${JSON.stringify(target)}, { credentials: 'include' }).then(() => console.log('reached'), () => console.log('blocked')); } catch (e) { console.log('blocked'); }`,
      'const end = Date.now() + 300; while (Date.now() < end) {}',
      'console.log(globalThis.origin + "," + typeof document + "," + typeof localStorage);',
    ].join('\n'))
    await expect(verdict(page)).toHaveText('틀렸습니다')
    // The code really ran (it printed from inside the opaque origin) and the fetch before it went nowhere.
    await expect(page.locator('.lj-v-diff')).toContainText('null,undefined,undefined')
    // The request the code made was refused, and the code saw that: it printed `blocked`, never `reached`.
    await expect(page.locator('.lj-v-diff')).toContainText('blocked')
    await expect(page.locator('.lj-v-diff')).not.toContainText('reached')
    expect(seen).toEqual([])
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
    await page.goto(HUB)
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
    await page.goto(HUB)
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
    await page.goto(HUB)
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
    await page.goto(HUB)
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
    await page.goto(HUB)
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
    await page.goto(HUB)
    const map = page.locator(MAP)
    await map.scrollIntoViewIfNeeded()
    const algo = map.locator('.pm-block[data-kind="a"]')
    await expect(algo.locator('.pm-cell').first()).toBeVisible({ timeout: 15_000 })
    const total = await algo.locator('.pm-cell').count()
    expect(total).toBeGreaterThan(700)
    await expect(algo.locator('.pm-cnt')).toHaveText(`${total}문제`)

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
    await expect(algo.locator('.pm-cnt')).toContainText(`/ ${total}문제`)
    await algo.locator('.pm-chip').first().click()
    await expect(algo.locator('.pm-cell.pm-off')).toHaveCount(0)

    // Keyboard moves between cells.
    await algo.locator('.pm-cell').first().focus()
    await page.keyboard.press('ArrowRight')
    await expect(algo.locator('.pm-cell').nth(1)).toBeFocused()
    await expect(page.locator('.pm-tip.is-on')).toBeVisible()
  })

  test('nothing overflows at phone width', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await setup(page)
    await page.goto(HUB)
    await page.locator('.lj').scrollIntoViewIfNeeded()
    await expect(verdict(page)).toHaveText('맞았습니다', { timeout: 15_000 })
    await page.locator(MAP).scrollIntoViewIfNeeded()
    await expect(page.locator('#problem-map .pm-cell').first()).toBeVisible({ timeout: 15_000 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
  })
})

test.describe('with motion', () => {
  test.use({ serviceWorkers: 'block' })

  test('the code is written out and then judged by itself', async ({ page }) => {
    await setup(page)
    await page.goto(HUB)
    await expect(editor(page)).toHaveValue('', { timeout: 5_000 }).catch(() => {})
    await expect(page.locator('.lj-stages > li[data-s="run"]').first()).toBeVisible({ timeout: 10_000 })
    await expect(verdict(page)).toHaveText('맞았습니다', { timeout: 20_000 })
    await expect(editor(page)).toHaveValue(/tails\.length/)
  })
})

test.describe('the map view and who gets what', () => {
  test.use({ serviceWorkers: 'block' })
  const cells = (page) => page.locator('#problem-map .pm-block[data-kind="a"] .pm-cell')
  // Puts the pointer where the cell is drawn, as a hand does. locator.hover() would refuse: on a tilted board the taller column in
  // front covers the middle of some cells, so Playwright's hit-target check never lets the mouse move and the board never gets touched.
  const pointAt = async (page, i) => {
    const box = await cells(page).nth(i).boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  }

  test('visitors start on 입체, the 평면 | 입체 choice is remembered and a hand on the board lays it flat', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await setup(page)
    await page.goto(HUB)
    const block = page.locator('#problem-map .pm-block[data-kind="a"]')
    await expect(cells(page).first()).toBeAttached({ timeout: 15_000 })
    await expect(block).toHaveAttribute('data-view', 'tilt')
    await expect(page.getByRole('button', { name: '입체' })).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: '평면' }).click()
    await expect(block).toHaveAttribute('data-view', 'flat')
    expect(await page.evaluate(() => localStorage.getItem('kwcoms-problem-map-view:v1'))).toBe('flat')
    await page.reload()
    await expect(cells(page).first()).toBeAttached({ timeout: 15_000 })
    await expect(block).toHaveAttribute('data-view', 'flat')
    await page.getByRole('button', { name: '입체' }).click()
    await expect(block).not.toHaveAttribute('data-flat', /.*/)
    await pointAt(page, 3)
    await expect(block).toHaveAttribute('data-flat', 'true')
  })

  test('a pointer put on any drawn cell of the tilted board lays it flat and it stays flat', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await setup(page)
    await page.goto(HUB)
    const block = page.locator('#problem-map .pm-block[data-kind="a"]')
    await expect(cells(page).first()).toBeAttached({ timeout: 15_000 })
    await expect(block).toHaveAttribute('data-view', 'tilt')
    await block.scrollIntoViewIfNeeded()
    // 0, 2, 3, 210, 316 and 342 are cells whose middle another column covers while the board is tilted.
    for (const i of [0, 2, 3, 100, 210, 316, 342, 400]) {
      await page.mouse.move(5, 5)
      await expect(block).not.toHaveAttribute('data-flat', /.*/)
      await expect(block).not.toHaveAttribute('data-rising', /.*/, { timeout: 5_000 })
      await pointAt(page, i)
      await expect(block).toHaveAttribute('data-flat', 'true')
      await page.waitForTimeout(700)
      await expect(block).toHaveAttribute('data-flat', 'true')
    }
  })

  test('in 입체 a higher tier stands higher: its top face is lifted out of the board, and laying the board flat drops it', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await setup(page)
    await page.goto(HUB)
    const block = page.locator('#problem-map .pm-block[data-kind="a"]')
    await expect(cells(page).first()).toBeAttached({ timeout: 15_000 })
    await expect(block).toHaveAttribute('data-view', 'tilt')
    await page.locator('#problem-map .pm-gridbox').scrollIntoViewIfNeeded()
    const lift = (tier) => cells(page).and(page.locator(`.pm-l${tier}`)).first().evaluate((el) => parseFloat(getComputedStyle(el).translate.split(' ')[1]) || 0)
    // The wave takes under a second; afterwards every tier sits at its own height, higher tiers further up (smaller y).
    // Each tier settles at its column height L x cos(35deg) up the screen: 8, 19, 33, 50, 69 board units.
    const settled = [8, 19, 33, 50, 69].map((L) => -L * 0.8192)
    await expect.poll(async () => {
      const heights = await Promise.all([0, 1, 2, 3, 4].map(lift))
      return heights.every((h, t) => Math.abs(h - settled[t]) < 1)
    }, { timeout: 5_000 }).toBe(true)
    await page.getByRole('button', { name: '평면' }).click()
    expect(await lift(4)).toBe(0)
  })

  test('on a phone the map is flat and has no toggle', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await setup(page)
    await page.goto(HUB)
    await page.locator(MAP).scrollIntoViewIfNeeded()
    await expect(cells(page).first()).toBeAttached({ timeout: 15_000 })
    await expect(page.locator('#problem-map .pm-block')).toHaveAttribute('data-view', 'flat')
    await expect(page.locator('.pm-view')).toHaveCount(0)
  })

  test('perf lite keeps the map flat and hides the toggle, whatever was stored', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await setup(page)
    await page.addInitScript(() => {
      try { localStorage.setItem('kwcoms-perf-mode:v1', 'lite'); localStorage.setItem('kwcoms-problem-map-view:v1', 'tilt') } catch { /* sandboxed frame */ }
    })
    await page.goto(HUB)
    await page.locator(MAP).scrollIntoViewIfNeeded()
    await expect(cells(page).first()).toBeAttached({ timeout: 15_000 })
    await expect(page.locator('#problem-map .pm-block')).toHaveAttribute('data-view', 'flat')
    await expect(page.locator('.pm-view')).toHaveCount(0)
  })

  test('members get the flat map, lit solved cells, and never the demo or its chunk', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await setup(page)
    await asMember(page)
    await page.route('**/study/api/club', (route) => route.fulfill({ json: { stats: {}, problems: [], total: 0, solvers: [], count: 0, median: null, ownVote: null, canVote: false } }))
    await page.route('**/study/api/progress**', (route) => route.fulfill({ json: { solved: [1100, 12002], solvedToday: 0, streak: 0 } }))
    const requested = []
    page.on('request', (request) => requested.push(request.url()))
    await page.goto(HUB)
    // Open by default for members too; folding it is the reader's choice and is remembered.
    await expect(page.getByRole('button', { name: '문제 지도 접기' })).toHaveAttribute('aria-expanded', 'true')
    await expect(cells(page).first()).toBeAttached({ timeout: 15_000 })
    await expect(page.locator('#problem-map .pm-block')).toHaveAttribute('data-view', 'flat')
    await expect(page.locator('#problem-map .pm-cell.pm-done')).toHaveCount(2)
    await expect(page.locator('.lj')).toHaveCount(0)
    expect(requested.filter((url) => /LiveJudge|judge-sandbox/.test(url))).toEqual([])
    // Folding sticks across a reload.
    await page.getByRole('button', { name: '문제 지도 접기' }).click()
    await expect(page.locator('#problem-map .pm-cell')).toHaveCount(0)
    await page.reload()
    await expect(page.getByRole('button', { name: '문제 지도 펼치기' })).toHaveAttribute('aria-expanded', 'false')
    await expect(page.locator('#problem-map .pm-cell')).toHaveCount(0)
  })

  test('the community page keeps the site colors: the zone tokens do not leak', async ({ page }) => {
    await setup(page)
    await page.goto('/community')
    const outside = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
    await page.goto(HUB)
    await expect(page.locator('.judge-zone')).toBeVisible()
    const zone = await page.evaluate(() => getComputedStyle(document.querySelector('.judge-zone')).backgroundColor)
    expect(zone).not.toBe(outside)
    await page.goto('/community')
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(outside)
    await expect(page.locator('.judge-zone')).toHaveCount(0)
  })

  test('the board lies flat once, the cells then stay put, and a cell is a single box with no extra faces', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await setup(page)
    await page.goto(HUB)
    const block = page.locator('#problem-map .pm-block[data-kind="a"]')
    await expect(cells(page).first()).toBeAttached({ timeout: 15_000 })
    await expect(block).toHaveAttribute('data-view', 'tilt')
    const faces = await cells(page).first().evaluate((el) => [getComputedStyle(el, '::before').content, getComputedStyle(el, '::after').content, getComputedStyle(el).transformStyle])
    expect(faces).toEqual(['none', 'none', 'flat'])
    await page.locator('#problem-map .pm-gridbox').scrollIntoViewIfNeeded()
    await page.evaluate(() => document.querySelector('#problem-map .pm-gridbox').scrollIntoView({ block: 'start' }))
    // Every pointer move stays inside the block and inside the viewport, so the board is left once, not re-entered.
    const board = await page.locator('#problem-map .pm-gridbox').boundingBox()
    const inside = (dx, dy) => page.mouse.move(board.x + board.width * dx, Math.min(850, Math.max(120, board.y + Math.min(board.height, 700) * dy)))
    await inside(0.5, 0.5)
    await expect(block).toHaveAttribute('data-flat', 'true')
    await page.waitForTimeout(900)
    const target = cells(page).nth(40)
    const before = await target.boundingBox()
    await inside(0.1, 0.2)
    await inside(0.9, 0.3)
    await page.waitForTimeout(300)
    const after = await target.boundingBox()
    expect([after.x, after.y]).toEqual([before.x, before.y])
    // The tilted board has its own height: laying it flat moves nothing below it.
    expect(await page.evaluate(() => document.querySelector('#problem-map .pm-gridbox').getBoundingClientRect().height)).toBeLessThan(700)
  })

  test('arrow keys walk the cells only from a cell, and a cell says whether it is the demo problem', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await setup(page)
    await page.goto(HUB)
    await expect(cells(page).first()).toBeAttached({ timeout: 15_000 })
    const active = () => page.evaluate(() => ({ tag: document.activeElement.tagName, i: document.activeElement.dataset.i ?? null }))
    await page.locator('#problem-map .pm-chip').first().focus()
    await page.keyboard.press('ArrowDown')
    expect((await active()).tag).toBe('BUTTON')
    await cells(page).first().focus()
    await page.keyboard.press('ArrowRight')
    expect((await active()).i).toBe('1')
    await page.keyboard.press('ArrowDown')
    expect(Number((await active()).i)).toBeGreaterThan(1)
    await expect(page.locator('#problem-map a.pm-live')).toHaveAttribute('aria-label', /12002번.*위에서 채점한 문제/)
  })
})

