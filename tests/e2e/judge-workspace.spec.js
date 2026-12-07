import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { asMember, mockOptionalApis } from './visualSupport.js'

test.use({ reducedMotion: 'reduce' })

test('numbered workspace keeps code while changing language and editor appearance', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.goto('/study/algorithms/1100/submit?lang=cpp')
  const editor = page.locator('.ex-editor .cm-content')
  await expect(page.getByRole('tab', { name: 'C++' })).toHaveAttribute('aria-selected', 'true')
  await expect(editor.locator('.cm-placeholder')).toBeVisible()
  await editor.click()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.insertText('#include <iostream>\nint main(){std::cout << 42;}')

  await page.getByRole('tab', { name: 'Python' }).click()
  await page.getByRole('tab', { name: 'C++' }).click()
  await expect(editor).toContainText('std::cout << 42')

  await page.getByRole('tab', { name: 'JavaScript' }).click()
  await expect(editor.locator('.cm-placeholder')).toBeVisible()
  await page.getByRole('tab', { name: 'C++' }).click()
  await expect(editor).toContainText('std::cout << 42')

  await page.getByRole('link', { name: '코딩 설정' }).click()
  await page.getByLabel('코드 색상').selectOption('paper')
  await page.getByLabel('글자 크기').selectOption('18')
  await page.getByLabel('긴 줄 자동 줄바꿈').check()
  await page.getByRole('button', { name: '설정 저장' }).click()
  await expect(page.getByText('코딩 설정을 저장했습니다.')).toBeVisible()
  await page.getByRole('link', { name: '문제로 돌아가기' }).click()
  await expect(page).toHaveURL(/\/study\/algorithms\/1100\/submit\?lang=cpp$/)
  await expect(page.locator('.cm-editor')).toHaveCSS('font-size', '18px')
  await expect(page.locator('.cm-editor')).toHaveCSS('background-color', 'rgb(248, 250, 252)')
  await expect(editor).toContainText('std::cout << 42')
  await page.reload()
  await expect(page.locator('.cm-editor')).toHaveCSS('font-size', '18px')
  await expect(page.locator('.cm-content')).toHaveClass(/cm-lineWrapping/)
  await expect(editor).toContainText('std::cout << 42')
})

test('a personal template starts a new solution and the mobile explanation remains readable', async ({ page }, info) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/study/algorithms/settings')
  await page.getByLabel('기본 언어').selectOption('cpp')
  await page.getByLabel('템플릿 언어').selectOption('cpp')
  const template = page.getByRole('textbox', { name: 'C++ 기본 템플릿 편집기' })
  await template.click()
  await page.keyboard.insertText('// 내 공통 코드\nint main() {}')
  await page.getByRole('button', { name: '설정 저장' }).click()
  await expect(page.getByText('코딩 설정을 저장했습니다.')).toBeVisible()
  await page.goto('/study/algorithms/11001/submit')
  const editor = page.locator('.ex-editor .cm-content')
  await expect(page.getByRole('tab', { name: 'C++' })).toHaveAttribute('aria-selected', 'true')
  await expect(editor).toContainText('내 공통 코드')
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  await expect(page.locator('#judge-workspace')).toBeInViewport()
  await expect(page.getByRole('button', { name: '입출력 기본 코드' })).toHaveCount(0)
  await page.screenshot({ path: info.outputPath('judge-mobile.png') })
  const { violations } = await new AxeBuilder({ page }).include('.judge-problem').withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(violations.filter(({ impact }) => ['serious', 'critical'].includes(impact))).toEqual([])
  await page.goto('/study/algorithms/11001?lang=java')
  await expect(page.locator('.ex-statement')).toHaveCSS('font-size', '17px')
  await page.goto('/study/algorithms/11001/submit?lang=java')
  await expect(page.getByRole('tab', { name: 'Java', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(editor.locator('.cm-placeholder')).toBeVisible()
})

test('numbered submission shows private verdicts and shares only verified progress', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.addInitScript(() => {
    navigator.share = async (payload) => { window.__sharedAchievement = payload }
  })
  await page.route('**/study/api/progress', (route) => route.fulfill({ status: 200, json: { solved: [], solvedToday: 0, streak: 0 } }))
  await page.route('**/study/api/run', (route) => {
    const request = route.request().postDataJSON()
    expect(request.problemNumber).toBe(1100)
    expect(request.lang).toBe('python')
    expect(request.tests).toBeUndefined()
    return route.fulfill({ status: 200, json: {
      judge: { passed: 3, total: 3, solved: true, verdicts: ['correct', 'correct', 'correct'], diagnostics: [], timeMs: 18 },
      progress: { solved: [1100], solvedToday: 1, streak: 1 },
    } })
  })
  await page.goto('/study/algorithms/1100/submit')
  await expect(page.getByRole('button', { name: '해결 성취 공유하기' })).toHaveCount(0)
  await page.getByRole('button', { name: '제출', exact: true }).click()
  await expect(page.locator('[data-ex-result-summary]')).toContainText('3/3 통과')
  await expect(page.locator('.judge-verdict-list li')).toHaveCount(3)
  await expect(page.locator('.ex-case')).toHaveCount(0)
  await expect(page.getByText('누적 1문제 해결')).toBeVisible()
  await expect(page.locator('[data-ex-result-summary]').getByRole('link', { name: '내 제출에서 보기' })).toHaveAttribute('href', '/study/algorithms/1100/status')
  await page.getByRole('button', { name: '해결 성취 공유하기' }).click()
  const share = await page.evaluate(() => window.__sharedAchievement)
  expect(share.text).toContain('1100번 구간 합 질의 해결')
  expect(share.url).toContain('/study/algorithms/1100')
})

for (const width of [320, 390]) {
  test(`numbered mobile submit screen keeps the editor across views at ${width}px`, async ({ page }, info) => {
    await mockOptionalApis(page)
    await asMember(page)
    await page.setViewportSize({ width, height: 760 })
    let submitted
    await page.route('**/study/api/run', (route) => {
      const body = route.request().postDataJSON()
      if (!body.problemNumber) return route.fulfill({ json: { ok: true, stage: 'run', stdout: '42\n', stderr: '', exitCode: 0 } })
      submitted = body
      return route.fulfill({ json: {
        judge: { passed: 3, total: 3, solved: true, verdicts: ['correct', 'correct', 'correct'], diagnostics: [], timeMs: 10 },
        progress: { solved: [1100], solvedToday: 1, streak: 1 },
      } })
    })
    await page.goto('/study/algorithms/1100')
    const views = page.getByRole('navigation', { name: '문제 메뉴' })
    const editor = page.locator('#judge-code .cm-content')
    await expect(page.locator('#judge-statement')).toBeVisible()
    await expect(page.locator('#judge-code')).toHaveCount(0)
    await page.getByRole('link', { name: '제출하기' }).first().click()
    await expect(page).toHaveURL(/\/study\/algorithms\/1100\/submit$/)
    await expect(views.getByRole('link', { name: '제출', exact: true })).toHaveAttribute('aria-current', 'page')
    await expect(editor).toBeVisible()
    await editor.click()
    await page.keyboard.press('ControlOrMeta+A')
    await page.keyboard.insertText('print(42)')
    await expect(page.getByText(/자동 저장됨/)).toBeVisible()
    await views.getByRole('link', { name: '문제', exact: true }).click()
    await expect(page.locator('#judge-statement')).toBeVisible()
    await views.getByRole('link', { name: '제출', exact: true }).click()
    await expect(editor).toContainText('print(42)')
    await editor.click()
    await page.keyboard.press('ControlOrMeta+Enter')
    await expect(page.locator('#judge-results')).toContainText('42')
    await editor.click()
    await page.keyboard.press('ControlOrMeta+Shift+Enter')
    await expect(page.locator('[data-ex-result-summary]')).toContainText('3/3 통과')
    await page.screenshot({ path: info.outputPath(`judge-results-${width}.png`) })
    expect(submitted).toMatchObject({ problemNumber: 1100, code: 'print(42)' })
    await page.getByRole('button', { name: '문제 보기' }).click()
    await expect(page.locator('#judge-statement')).toBeVisible()
    await expect(editor).toContainText('print(42)')
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  })
}

test('the problem, submit and status views are separate routes and keep query params', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.goto('/study/algorithms/1100?lang=cpp')
  await expect(page.locator('#judge-code')).toHaveCount(0)
  await page.getByRole('link', { name: '내 제출', exact: true }).click()
  await expect(page).toHaveURL(/\/study\/algorithms\/1100\/status\?lang=cpp$/)
  await page.goto('/study/algorithms/1100/other')
  await expect(page.locator('.ex-editor')).toHaveCount(0)
  await expect(page.getByRole('navigation', { name: '문제 메뉴' })).toHaveCount(0)
})

test('the statement panel on the submit screen is remembered and the editor can be widened', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/study/algorithms/1100/submit')
  await expect(page.locator('#judge-statement')).toHaveCount(0)
  await page.getByRole('button', { name: '문제 보기' }).click()
  await expect(page.locator('#judge-statement')).toBeVisible()
  await expect(page.locator('#judge-code .cm-content')).toBeVisible()
  await page.reload()
  await expect(page.locator('#judge-statement')).toBeVisible()
  await page.getByRole('button', { name: '문제 닫기' }).click()
  await page.reload()
  await expect(page.locator('#judge-statement')).toHaveCount(0)
  const before = (await page.locator('#judge-code .cm-editor').boundingBox()).height
  await page.getByRole('button', { name: '넓게 보기' }).click()
  expect((await page.locator('#judge-code .cm-editor').boundingBox()).height).toBeGreaterThan(before)
})

test('running every example shows expected and actual output per example', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  let tests
  await page.route('**/study/api/run', (route) => {
    const body = route.request().postDataJSON()
    tests = body.tests
    return route.fulfill({ json: { ok: true, stage: 'run', stderr: '', diagnostics: [], timeMs: 3,
      results: body.tests.map(() => ({ stdout: '7\n', stderr: '', exitCode: 0, timedOut: false, truncated: false, timeMs: 2 })) } })
  })
  await page.goto('/study/algorithms/1100/submit')
  await page.getByRole('button', { name: '예제 전체 실행' }).click()
  const report = page.locator('[data-example-results]')
  await expect(report).toContainText('예제 0/1 통과')
  await expect(report.locator('.ex-case').first()).toContainText('기대 출력')
  await expect(report.locator('.ex-case').first()).toContainText('실제 출력')
  expect(tests).toHaveLength(1)
})

test('submit then my submissions lists the new row from the mocked history', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  const rows = []
  await page.route('**/study/api/progress**', (route) => {
    const url = new URL(route.request().url())
    if (url.searchParams.get('view') === 'submissions') {
      expect(url.searchParams.get('problem')).toBe('1100')
      return route.fulfill({ json: { submissions: rows } })
    }
    return route.fulfill({ json: { solved: [], solvedToday: 0, streak: 0 } })
  })
  await page.route('**/study/api/run', (route) => {
    rows.unshift({ id: 's1', number: 1100, lang: 'python', verdict: 'accepted', passed: 3, total: 3, timeMs: 21, context: 'practice', at: Date.now() })
    return route.fulfill({ json: { judge: { passed: 3, total: 3, solved: true, verdicts: ['correct', 'correct', 'correct'], diagnostics: [], timeMs: 21 },
      progress: { solved: [1100], solvedToday: 1, streak: 1 } } })
  })
  await page.goto('/study/algorithms/1100/status')
  await expect(page.getByText('아직 기록이 없어요')).toBeVisible()
  await page.getByRole('navigation', { name: '문제 메뉴' }).getByRole('link', { name: '제출', exact: true }).click()
  await page.getByRole('button', { name: '제출', exact: true }).click()
  await expect(page.locator('[data-ex-result-summary]')).toContainText('3/3 통과')
  await page.locator('[data-ex-result-summary]').getByRole('link', { name: '내 제출에서 보기' }).click()
  const table = page.getByRole('table')
  await expect(table.getByText('맞았습니다')).toBeVisible()
  await expect(table.getByText('통과 3/3')).toBeVisible()
  await expect(table.getByText('Python')).toBeVisible()
})

test('a missing submissions endpoint reads as no records, and the status page filters by verdict', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/study/api/progress**', (route) => {
    const url = new URL(route.request().url())
    if (url.searchParams.get('view') !== 'submissions') return route.fulfill({ json: { solved: [], solvedToday: 0, streak: 0 } })
    if (url.searchParams.get('problem')) return route.fulfill({ status: 404, json: {} })
    return route.fulfill({ json: { submissions: [
      { id: 'a', number: 1100, lang: 'python', verdict: 'accepted', passed: 3, total: 3, timeMs: 5, context: 'practice', at: Date.now() },
      { id: 'b', number: 1101, lang: 'cpp', verdict: 'wrong', passed: 1, total: 3, timeMs: 6, context: 'battle', at: Date.now() - 3_600_000 },
    ] } })
  })
  await page.goto('/study/algorithms/1100/status')
  await expect(page.getByText('아직 기록이 없어요')).toBeVisible()
  await page.goto('/study/algorithms/status')
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(3)
  await page.getByLabel('결과').selectOption('wrong')
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(2)
  await expect(page.getByRole('table')).toContainText('1101번')
})

test('mobile diagnostics return to the editor and a busy run keeps its countdown visible', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.setViewportSize({ width: 390, height: 760 })
  await page.route('**/study/api/run', (route) => {
    const body = route.request().postDataJSON()
    if (body.problemNumber) return route.fulfill({ json: {
      judge: { passed: 0, total: 3, solved: false, compileError: true, verdicts: [],
        diagnostics: [{ line: 1, column: 1, severity: 'error', message: '문법 오류' }], stderr: '문법 오류' },
    } })
    return route.fulfill({ status: 429, headers: { 'Retry-After': '2' }, json: { error: 'busy', messageKo: '실행 대기 중' } })
  })
  await page.goto('/study/algorithms/1100/submit')
  await page.getByRole('button', { name: '제출', exact: true }).click()
  await expect(page.locator('#judge-results')).toContainText('컴파일 에러')
  await page.getByRole('button', { name: '1번째 줄: 문법 오류' }).click()
  await expect(page.locator('#judge-code')).toBeVisible()
  await expect(page.locator('#judge-code .cm-content')).toBeFocused()
  await page.getByRole('button', { name: '실행', exact: true }).click()
  await expect(page.locator('#judge-results')).toContainText('실행 대기 중')
  await expect(page.locator('#judge-results')).toContainText('2초 후 다시 시도할 수 있어요.')
})
