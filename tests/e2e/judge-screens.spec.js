import { expect, test } from '@playwright/test'
import { asMember, mockOptionalApis } from './visualSupport.js'

test.use({ reducedMotion: 'reduce' })

const club = (route) => route.fulfill({ json: { stats: {}, problems: [], total: 0, solvers: [], count: 0, median: null, ownVote: null, canVote: false } })

test('문제 → 제출하기 → 제출 lands on 채점 현황, shows 채점 중, then the verdict with the failed example', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/study/api/club', club)
  const rows = []
  await page.route('**/study/api/progress**', (route) => {
    const url = new URL(route.request().url())
    if (url.searchParams.get('view') === 'submissions') return route.fulfill({ json: { submissions: rows } })
    return route.fulfill({ json: { solved: [], solvedToday: 0, streak: 0 } })
  })
  let release
  const gate = new Promise((resolve) => { release = resolve })
  await page.route('**/study/api/run', async (route) => {
    await gate
    rows.unshift({ id: 's9', number: 1100, lang: 'python', verdict: 'wrong', passed: 1, total: 3, timeMs: 30, context: 'practice', at: Date.now() })
    return route.fulfill({ json: { judge: { passed: 1, total: 3, solved: false, verdicts: ['correct', 'wrong', 'wrong'], diagnostics: [], timeMs: 30 } } })
  })
  await page.goto('/study/algorithms/1100')
  const rail = page.getByRole('complementary', { name: '풀이 현황' })
  await expect(rail.getByText('미해결')).toBeVisible()
  await rail.getByRole('link', { name: '제출하기' }).click()
  await expect(page).toHaveURL(/\/study\/algorithms\/1100\/submit$/)
  await page.getByRole('button', { name: '제출', exact: true }).click()
  await expect(page).toHaveURL(/\/study\/algorithms\/1100\/status$/)
  const table = page.getByRole('table')
  // Focus lands on the status heading, not on body.
  await expect(page.getByRole('heading', { name: '내 제출' })).toBeFocused()
  await expect(page.locator('[data-verdict-announcement]')).toHaveText('')
  await expect(table.getByRole('status')).toHaveText('채점 중')
  await expect(page.getByRole('navigation', { name: '문제 메뉴' }).getByRole('link', { name: '채점 현황' })).toHaveAttribute('aria-current', 'page')
  release()
  await expect(table.getByText('틀렸습니다')).toBeVisible()
  await expect(page.locator('[data-verdict-announcement]')).toHaveText('틀렸습니다, 1/3 통과')
  await expect(table.getByText('채점 중')).toHaveCount(0)
  await expect(table.getByText('1/3 통과')).toBeVisible()
  // The one that did not pass opens by itself. Private cases show only the verdict per case, never the expected output.
  await expect(table.locator('.judge-verdict-list li')).toHaveCount(3)
  await expect(table.locator('.ex-case')).toHaveCount(0)
  await expect(page.getByRole('link', { name: '전체 채점 현황' })).toHaveAttribute('href', '/study/algorithms/status')
  // The rail on 문제 shows the same verdict and links to 채점 현황.
  await page.getByRole('navigation', { name: '문제 메뉴' }).getByRole('link', { name: '문제', exact: true }).click()
  await expect(rail.getByRole('link', { name: /틀렸습니다/ })).toHaveAttribute('href', '/study/algorithms/1100/status')
})

test('an unknown CTF view is a 404 like the algorithm side', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: [] }))
  await page.goto('/study/ctf/2/foo')
  await expect(page.getByRole('heading', { name: /찾을 수 없|404/ }).first()).toBeVisible()
})

test('a submission that fails to start reports it on 채점 현황 without a row', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/study/api/club', club)
  await page.route('**/study/api/progress**', (route) => route.fulfill({ json: { submissions: [], solved: [], solvedToday: 0, streak: 0 } }))
  await page.route('**/study/api/run', (route) => route.fulfill({ status: 429, headers: { 'Retry-After': '2' }, json: { error: 'busy', messageKo: '실행 대기 중' } }))
  await page.goto('/study/algorithms/1100/submit')
  await page.getByRole('button', { name: '제출', exact: true }).click()
  await expect(page).toHaveURL(/\/status$/)
  await expect(page.getByText('실행 대기 중')).toBeVisible()
  await expect(page.getByRole('table')).toHaveCount(0)
})

test('"이 예제로 실행" opens 제출 with the example in stdin and runs it', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/study/api/club', club)
  let stdin
  await page.route('**/study/api/run', (route) => {
    stdin = route.request().postDataJSON().stdin
    return route.fulfill({ json: { ok: true, stage: 'run', stdout: '42\n', stderr: '', exitCode: 0, diagnostics: [], timeMs: 3 } })
  })
  await page.goto('/study/algorithms/1100')
  await expect(page.getByRole('heading', { name: '예제 입력 1' })).toBeVisible()
  await expect(page.getByRole('heading', { name: '예제 출력 1' })).toBeVisible()
  await page.getByRole('button', { name: '이 예제로 실행' }).first().click()
  await expect(page).toHaveURL(/\/study\/algorithms\/1100\/submit$/)
  await expect(page.locator('#judge-results')).toContainText('42')
  await expect(page.getByRole('textbox', { name: /직접 실행 입력/ })).toHaveValue(stdin)
  expect(stdin).toContain('5 2')
})

test('문제 펼치기 opens the statement beside the editor and the choice is remembered', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/study/api/club', club)
  await page.goto('/study/algorithms/1100/submit')
  const toggle = page.getByRole('button', { name: '문제 펼치기' })
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('#pj-panel')).toHaveCount(0)
  await toggle.click()
  const panel = page.locator('#pj-panel')
  await expect(panel).toContainText('수열에서 L번째부터 R번째까지의 합')
  const [editor, side] = await Promise.all([page.locator('#judge-code').boundingBox(), panel.boundingBox()])
  expect(side.x + side.width).toBeLessThanOrEqual(editor.x + 1)
  expect(side.width / (side.width + editor.width)).toBeGreaterThan(0.3)
  expect(side.width / (side.width + editor.width)).toBeLessThan(0.5)
  await page.reload()
  await expect(page.getByRole('button', { name: '문제 접기' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('#pj-panel')).toBeVisible()
  await page.getByRole('button', { name: '문제 접기' }).click()
  await expect(page.locator('#pj-panel')).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('button', { name: '문제 펼치기' })).toBeVisible()
})

test('the editor stays tall and the header carries number, title and tier on one line', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/study/api/club', club)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/study/algorithms/1100/submit')
  const box = await page.locator('.ex-editor').boundingBox()
  expect(box.height).toBeGreaterThanOrEqual(0.6 * 900 - 2)
  await page.goto('/study/algorithms/1100')
  const number = await page.locator('.pj-number').boundingBox()
  const title = await page.locator('.pj-head h1').boundingBox()
  expect(Math.abs((number.y + number.height) - (title.y + title.height))).toBeLessThanOrEqual(2)
  const statement = await page.locator('.pj-statement').boundingBox()
  expect(statement.width).toBeLessThanOrEqual(760)
  await expect(page.getByRole('complementary', { name: '풀이 현황' })).toBeVisible()
})

test('old hash links open the matching screen', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/study/api/club', club)
  await page.goto('/study/algorithms/1100#judge-results')
  await expect(page).toHaveURL(/\/study\/algorithms\/1100\/status$/)
  await page.goto('/study/algorithms/1100#judge-workspace')
  await expect(page).toHaveURL(/\/study\/algorithms\/1100\/submit#judge-workspace$/)
  await page.goto('/study/algorithms/1100#judge-help')
  await expect(page).toHaveURL(/\/study\/algorithms\/1100\/help$/)
})

test('CTF shows no points: not in the catalog, the sort menu or the problem header, and old ?sort=points links use the number order', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  const web = { id: 'web-session-order', number: 1, title: '세션 기록 읽기', category: 'WEB', difficulty: 'BEGINNER', points: 100, summary: '가상 요청 기록을 순서대로 확인합니다.', solvedCount: 2, tier: 3 }
  const app = { id: 'app-state-review', number: 2, title: '앱 상태 흐름', category: 'APP', difficulty: 'ADVANCED', points: 300, summary: '가상 앱 이벤트를 비교합니다.', solvedCount: 0, tier: 14 }
  await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: [app, web] }))
  await page.route('**/api/ctf/progress', (route) => route.fulfill({ json: { solvedIds: [] } }))
  await page.route('**/api/ctf/challenges/app-state-review', (route) => route.fulfill({ json: { challenge: app, briefing: '상황', hint: '힌트', flagFormat: 'COMS{...}', artifacts: [{ name: 'a.txt', content: 'x' }] } }))
  await page.route('**/api/ctf/challenges/*/vote', (route) => route.fulfill({ json: { count: 0, median: null, ownVote: null, canVote: false } }))
  await page.goto('/study/ctf?sort=points')
  await expect(page.getByRole('combobox', { name: '정렬' })).toHaveValue('number')
  await expect(page.getByRole('combobox', { name: '정렬' }).locator('option')).toHaveText(['문제 번호순', '쉬운 난이도순', '최신순', '제목순', '어려운 난이도순', '푼 사람 많은 순', '푼 사람 적은 순'])
  await expect(page.locator('.judge-table-row').first()).toContainText('세션 기록 읽기')
  await expect(page.locator('main')).not.toContainText(/\d+점|점수/)
  await page.goto('/study/ctf/2')
  await expect(page.getByRole('heading', { name: '앱 상태 흐름' })).toBeVisible()
  await expect(page.locator('main')).not.toContainText(/\d+점|점수/)
  await expect(page.getByRole('navigation', { name: '문제 메뉴' }).getByRole('link')).toHaveText(['문제', '질문', '풀이', '푼 사람', '후기'])
  await expect(page.getByRole('complementary', { name: '문제 정보' })).toBeVisible()
})
