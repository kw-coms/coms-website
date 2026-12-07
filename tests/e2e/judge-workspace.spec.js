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
  const { violations } = await new AxeBuilder({ page }).include('.pj').withTags(['wcag2a', 'wcag2aa']).analyze()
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
  await expect(page).toHaveURL(/\/study\/algorithms\/1100\/status$/)
  const table = page.getByRole('table')
  await expect(table.getByText('맞았습니다!!')).toBeVisible()
  await expect(table.getByText('3/3 통과')).toBeVisible()
  // A private-case verdict list hides the cases themselves: no expected or actual output.
  await table.getByRole('button', { name: /^(방금|#)/ }).first().click()
  await expect(page.locator('.judge-verdict-list li')).toHaveCount(3)
  await expect(page.locator('.ex-case')).toHaveCount(0)
  await expect(page.getByText('누적 1문제 해결')).toBeVisible()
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
    await expect(page.locator('#judge-code')).toBeHidden()
    await views.getByRole('link', { name: '제출', exact: true }).click()
    await expect(page).toHaveURL(/\/study\/algorithms\/1100\/submit$/)
    await expect(views.getByRole('link', { name: '제출', exact: true })).toHaveAttribute('aria-current', 'page')
    await expect(editor).toBeVisible()
    await editor.click()
    await page.keyboard.press('ControlOrMeta+A')
    await page.keyboard.insertText('print(42)')
    await expect(page.getByText(/자동 저장됨/)).toBeVisible()
    await views.getByRole('link', { name: '문제', exact: true }).click()
    await expect(page.locator('#judge-statement')).toBeVisible()
    await expect(editor).toBeHidden()
    await views.getByRole('link', { name: '제출', exact: true }).click()
    await expect(editor).toContainText('print(42)')
    await editor.click()
    await page.keyboard.press('ControlOrMeta+Enter')
    await expect(page.locator('#judge-results')).toContainText('42')
    await editor.click()
    await page.keyboard.press('ControlOrMeta+Shift+Enter')
    await expect(page).toHaveURL(/\/study\/algorithms\/1100\/status$/)
    await expect(page.getByRole('table')).toContainText('맞았습니다!!')
    await page.screenshot({ path: info.outputPath(`judge-results-${width}.png`) })
    expect(submitted).toMatchObject({ problemNumber: 1100, code: 'print(42)' })
    await views.getByRole('link', { name: '제출', exact: true }).click()
    await expect(editor).toContainText('print(42)')
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  })
}

test('the screens are routes that keep query params: 문제, 제출, 채점 현황, 푼 사람, 힌트·질문', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/study/api/club', (route) => route.fulfill({ json: { total: 0, solvers: [] } }))
  await page.goto('/study/algorithms/1100?lang=cpp')
  const tabs = page.getByRole('navigation', { name: '문제 메뉴' })
  await expect(tabs.getByRole('link')).toHaveText(['문제', '제출', '채점 현황', '푼 사람', '후기', '힌트·질문'])
  await expect(tabs.getByRole('link', { name: '문제', exact: true })).toHaveAttribute('aria-current', 'page')
  await expect(page.locator('#judge-statement')).toBeInViewport()
  await expect(page.locator('#judge-code')).toHaveCount(0)
  await tabs.getByRole('link', { name: '채점 현황', exact: true }).click()
  await expect(page).toHaveURL(/\/study\/algorithms\/1100\/status\?lang=cpp$/)
  await expect(tabs.getByRole('link', { name: '채점 현황', exact: true })).toHaveAttribute('aria-current', 'page')
  await expect(page.locator('#judge-statement')).toHaveCount(0)
  await tabs.getByRole('link', { name: '푼 사람', exact: true }).click()
  await expect(page).toHaveURL(/\/study\/algorithms\/1100\/solvers\?lang=cpp$/)
  await expect(page.getByText('아직 푼 사람이 없어요. 첫 번째가 되어 보세요.')).toBeVisible()
  await tabs.getByRole('link', { name: '힌트·질문', exact: true }).click()
  await expect(page).toHaveURL(/\/study\/algorithms\/1100\/help\?lang=cpp$/)
  await expect(page.locator('#judge-help')).toBeVisible()
  await expect(tabs.getByRole('link', { name: '힌트·질문', exact: true })).toHaveAttribute('aria-current', 'page')
  await page.goto('/study/algorithms/1100/other')
  await expect(page.locator('.ex-editor')).toHaveCount(0)
  await expect(tabs).toHaveCount(0)
})

test('the submit route and old anchors open the editor, old help anchor opens the question tab', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.goto('/study/algorithms/1100/submit')
  await expect(page.getByRole('navigation', { name: '문제 메뉴' }).getByRole('link', { name: '제출', exact: true })).toHaveAttribute('aria-current', 'page')
  await expect(page.locator('#judge-statement')).toHaveCount(0)
  await expect(page.locator('#judge-code .cm-content')).toBeFocused()
  await page.goto('/study/algorithms/1100#judge-results')
  await expect(page).toHaveURL(/\/study\/algorithms\/1100\/status$/)
  await page.goto('/study/algorithms/1100#judge-workspace')
  await expect(page).toHaveURL(/\/study\/algorithms\/1100\/submit#judge-workspace$/)
  await page.goto('/study/algorithms/1100#judge-help')
  await expect(page).toHaveURL(/\/study\/algorithms\/1100\/help$/)
  await expect(page.locator('#judge-help')).toBeVisible()
})

test('mobile: the 제출 tab shows the editor in one column and the tabs keep a 44px target', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/study/algorithms/1100')
  const tabs = page.getByRole('navigation', { name: '문제 메뉴' })
  await expect(tabs.getByRole('link')).toHaveText(['문제', '제출', '채점 현황', '푼 사람', '후기', '힌트·질문'])
  for (const link of await tabs.getByRole('link').all()) expect((await link.boundingBox()).height).toBeGreaterThanOrEqual(44)
  await expect(page.locator('#judge-code')).toBeHidden()
  await tabs.getByRole('link', { name: '제출', exact: true }).click()
  await expect(page.locator('#judge-code .cm-content')).toBeVisible()
  await expect(page.locator('#judge-statement')).toBeHidden()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
})

test('the solvers tab lists who solved first, shows 20 until 모두 보기, and handles errors', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  let calls = 0
  let fail = true
  await page.route('**/study/api/club', (route) => {
    const body = route.request().postDataJSON()
    if (body.action !== 'progress-solvers') return route.fulfill({ json: { problems: [] } })
    expect(body.problem).toBe(1100)
    calls += 1
    if (fail) return route.fulfill({ status: 500, json: {} })
    return route.fulfill({ json: { total: 120, solvers: Array.from({ length: 30 }, (_, index) => ({
      name: index === 1 ? null : `푼사람${index + 1}`, solvedAt: Date.UTC(2026, 10, 30, 15, 30) + index * 86_400_000,
    })) } })
  })
  await page.goto('/study/algorithms/1100/solvers')
  await expect(page.getByRole('alert')).toContainText('푼 사람을 불러오지 못했어요')
  fail = false
  await page.getByRole('button', { name: '다시 시도' }).click()
  const rows = page.locator('.judge-solver-list li')
  await expect(rows).toHaveCount(20)
  await expect(page.locator('.judge-solvers-total')).toHaveText('120명')
  await expect(rows.first()).toContainText('푼사람1')
  await expect(rows.first()).toContainText('첫 해결')
  await expect(rows.first().locator('time')).toHaveText('2026.12.01')
  await expect(page.getByText('첫 해결')).toHaveCount(1)
  await expect(rows.nth(1)).toContainText('이름 미확인 회원')
  await page.getByRole('button', { name: /모두 보기/ }).click()
  await expect(rows).toHaveCount(30)
  expect(calls).toBe(2)
})

test('the solvers tab shows an empty state', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/study/api/club', (route) => route.fulfill({ json: { total: 0, solvers: [] } }))
  await page.goto('/study/algorithms/1100/solvers')
  await expect(page.getByText('아직 푼 사람이 없어요. 첫 번째가 되어 보세요.')).toBeVisible()
  await expect(page.locator('.judge-solver-list')).toHaveCount(0)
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
  await expect(page).toHaveURL(/\/study\/algorithms\/1100\/status$/)
  const table = page.getByRole('table')
  await expect(table.getByText('맞았습니다!!')).toBeVisible()
  await expect(table.getByText('3/3 통과')).toBeVisible()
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
  await expect(page).toHaveURL(/\/status$/)
  await expect(page.getByRole('table')).toContainText('컴파일 에러')
  await page.getByRole('button', { name: '1번째 줄: 문법 오류' }).click()
  await expect(page).toHaveURL(/\/submit$/)
  await expect(page.locator('#judge-code')).toBeVisible()
  await expect(page.locator('#judge-code .cm-content')).toBeFocused()
  await page.getByRole('button', { name: '실행', exact: true }).click()
  await expect(page.locator('#judge-results')).toContainText('실행 대기 중')
  await expect(page.locator('#judge-results')).toContainText('2초 후 다시 시도할 수 있어요.')
})

test('the screens stay centered at a capped width on large windows, with the tier beside the title', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  for (const width of [1440, 1920, 2560]) {
    await page.setViewportSize({ width, height: 1000 })
    await page.goto('/study/algorithms/1100')
    await expect(page.locator('.pj-body')).toBeVisible()
    const body = await page.locator('.pj-body').boundingBox()
    expect(body.width).toBeLessThanOrEqual(1480)
    expect(Math.abs(body.x - (width - body.x - body.width))).toBeLessThanOrEqual(2)
    const statement = await page.locator('.pj-statement').boundingBox()
    expect(statement.width).toBeLessThanOrEqual(760)
    const title = await page.locator('.pj-head h1').boundingBox()
    const tier = await page.locator('.pj-head .judge-tier').boundingBox()
    expect(tier.x - (title.x + title.width)).toBeLessThan(160)
  }
})

test('"이 예제로 실행" on a narrow screen opens 제출 and shows the result', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.setViewportSize({ width: 390, height: 844 })
  let stdin
  await page.route('**/study/api/run', (route) => {
    stdin = route.request().postDataJSON().stdin
    return route.fulfill({ json: { ok: true, stage: 'run', stdout: '42\n', stderr: '', exitCode: 0, diagnostics: [], timeMs: 3 } })
  })
  await page.goto('/study/algorithms/1100')
  await page.getByRole('button', { name: '이 예제로 실행' }).first().click()
  await expect(page).toHaveURL(/\/study\/algorithms\/1100\/submit/)
  await expect(page.locator('#judge-results')).toContainText('42')
  expect(stdin).toBeTruthy()
})
