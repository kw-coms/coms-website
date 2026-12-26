import { expect, test } from '@playwright/test'
import { asMember, mockOptionalApis } from './visualSupport.js'

test.use({ reducedMotion: 'reduce' })

const published = (limits = {}) => ({ number: 90_000, problem: { id: 'club-problem-90000', title: '두 배를 출력하세요', level: 1,
  difficultyTier: 2, topics: ['구현'], langs: ['c', 'cpp', 'java', 'python', 'javascript'], chapter: {},
  statement: '정수의 두 배를 출력합니다.', inputSpec: '정수 한 개', outputSpec: '정수의 두 배', examples: [{ stdin: '5', expected: '10' }],
  tests: [], starter: {}, solution: {}, mode: 'stdio', explain: '', hints: [], ...limits } })

async function mockClub(page, problem, stats = {}) {
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/study/api/club', route => {
    const action = route.request().postDataJSON().action
    if (action === 'problem-catalog') return route.fulfill({ json: { problems: [problem] } })
    if (action === 'vote-stats') return route.fulfill({ json: { stats } })
    if (action === 'vote-get') return route.fulfill({ json: { count: 0, median: null, canVote: false, ownVote: null } })
    return route.fulfill({ json: {} })
  })
  await page.route('**/study/api/progress**', route => route.fulfill({ json: { solved: [], solvedToday: 0, streak: 0 } }))
}

test('curated problem constraints and explanation accompany the sample', async ({ page }) => {
  await mockClub(page, published({ constraints: '정수는 1 이상입니다.', examples: [{ stdin: '5', expected: '10', explain: '5를 두 번 더하면 10입니다.' }] }))
  await page.goto('/study/algorithms/90000')
  const statement = page.locator('#judge-statement')
  await expect(statement.getByRole('heading', { name: '제한 조건' })).toBeVisible()
  await expect(statement).toContainText('정수는 1 이상입니다.')
  await expect(statement).toContainText('5를 두 번 더하면 10입니다.')
})

test('the problem page shows its own time and memory limits with the solver counts', async ({ page }, info) => {
  await mockClub(page, published({ timeLimitMs: 500, memoryLimitMb: 64 }), { 90000: { solved: 7, accepted: 7, wrong: 21 } })
  await page.goto('/study/algorithms/90000')
  const strip = page.getByRole('group', { name: '채점 제한' })
  await expect(strip).toContainText('시간 제한0.5초')
  await expect(strip).toContainText('메모리 제한64 MB')
  await expect(strip).toContainText('맞힌 사람7명')
  await expect(strip).toContainText('정답 비율25%')
  await expect(page.getByText('Java는 2배(시작 시간 0.5초 더), Python·JavaScript는 3배 시간을 줘요.')).toBeVisible()
  await page.screenshot({ path: info.outputPath('limits-1440.png') })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})

test('a problem without limits shows the defaults and leaves out counts the runner has not recorded', async ({ page }) => {
  await mockClub(page, published())
  await page.goto('/study/algorithms/90000')
  const strip = page.locator('.pj-limits dl')
  await expect(strip).toContainText('시간 제한1초')
  await expect(strip).toContainText('메모리 제한256 MB')
  await expect(strip).not.toContainText('정답 비율')
})

test('the strip fits a phone without sideways scrolling', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockClub(page, published({ timeLimitMs: 250, memoryLimitMb: 32 }), { 90000: { solved: 1234, accepted: 1234, wrong: 5678 } })
  await page.goto('/study/algorithms/90000')
  await expect(page.locator('.pj-limits dl')).toContainText('시간 제한0.25초')
  await page.screenshot({ path: info.outputPath('limits-390.png') })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})

test('시간 초과 and 메모리 초과 are told apart in the case list and the submissions table', async ({ page }) => {
  await mockClub(page, published({ memoryLimitMb: 32 }))
  await page.route('**/study/api/run', route => route.fulfill({ json: { judge: { passed: 1, total: 3, solved: false, verdicts: ['correct', 'memory', 'timeout'], diagnostics: [], timeMs: 40 } } }))
  await page.goto('/study/algorithms/90000/submit')
  await page.locator('.ex-editor .cm-content').fill('print(int(input()) * 2)')
  await page.getByRole('button', { name: '제출', exact: true }).click()
  await expect(page.getByText('1/3 통과', { exact: true })).toBeVisible()
  await expect(page.getByText('메모리 초과').first()).toBeVisible()
  await expect(page.getByText('시간 초과').first()).toBeVisible()
})

test('the authoring form takes optional limits with range hints and sends them only when filled in', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  const saves = []
  await page.route('**/study/api/club', route => {
    const body = route.request().postDataJSON()
    if (body.action === 'problem-list') return route.fulfill({ json: { proposals: [] } })
    if (body.action === 'problem-save') {
      saves.push(body.draft)
      return route.fulfill({ json: { proposal: { id: 'a'.repeat(24), title: body.draft.title, status: 'draft', revision: 0, updatedAt: Date.now(), number: null, verified: false, owned: true, draft: body.draft, note: '', verification: null } } })
    }
    return route.fulfill({ json: {} })
  })
  await page.goto('/study/algorithms/authoring')
  const time = page.getByLabel('시간 제한', { exact: false }), memory = page.getByLabel('메모리 제한', { exact: false })
  await expect(time).toHaveAttribute('min', '250'); await expect(time).toHaveAttribute('max', '1000')
  await expect(memory).toHaveAttribute('min', '32'); await expect(memory).toHaveAttribute('max', '256')
  await expect(page.getByText('250~1000ms, 비우면 1000ms예요.')).toBeVisible()
  await expect(page.getByText('32~256MB, 비우면 256MB예요.')).toBeVisible()
  await page.getByLabel('문제 제목').fill('제한 문제')
  await page.getByLabel('문제 내용').fill('설명')
  await page.getByRole('region', { name: '공개 예제' }).getByLabel('입력').fill('1')
  const cases = page.getByRole('region', { name: '비공개 채점 사례' })
  for (let index = 0; index < 5; index++) await cases.getByLabel('입력').nth(index).fill(String(index + 2))
  await page.getByRole('textbox', { name: '기준 코드' }).fill('print(1)')
  await page.getByRole('button', { name: '초안 저장' }).click()
  await expect.poll(() => saves.length).toBe(1)
  expect(saves[0]).not.toHaveProperty('timeLimitMs'); expect(saves[0]).not.toHaveProperty('memoryLimitMb')
  await time.fill('500'); await memory.fill('64')
  await page.getByRole('button', { name: '변경 저장' }).click()
  await expect.poll(() => saves.length).toBe(2)
  expect(saves[1]).toMatchObject({ timeLimitMs: 500, memoryLimitMb: 64 })
})
