import { expect, test } from '@playwright/test'
import { asMember, mockOptionalApis } from './visualSupport.js'

const base = { difficulty: 'BEGINNER', points: 100, summary: '가상 요약', tier: 3 }
const a = { ...base, id: 'web-rail-a', number: 1, title: '가상 기록 A', category: 'WEB', solvedCount: 3 }
const b = { ...base, id: 'crypto-rail-b', number: 2, title: '가상 암호 B', category: 'CRYPTO', solvedCount: 0 }
const c = { ...base, id: 'logs-rail-c', number: 3, title: '가상 로그 C', category: 'LOGS', solvedCount: 1 }

const detail = (challenge, extra = {}) => ({
  challenge, briefing: '가상 기록을 확인하세요.', hint: '첫 줄을 보세요.', flagFormat: 'COMS{...}',
  artifacts: [{ name: 'notes.txt', content: 'line one' }], author: "COM's 운영진", recentSolvers: [], ...extra,
})

async function mockMember(page, solved = []) {
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: [a, b, c] }))
  await page.route('**/api/ctf/progress', (route) => route.fulfill({ json: { solvedIds: solved } }))
  await page.route('**/api/ctf/challenges/*/vote', (route) => route.fulfill({ json: { count: 0, median: null, ownVote: null, canVote: false } }))
  await page.route('**/api/ctf/challenges/*/solvers', (route) => route.fulfill({ json: [] }))
}

for (const width of [1440, 390]) {
  test(`challenge rail, tabs and artifact download at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await mockMember(page, ['web-rail-a'])
    const at = (minutes) => new Date(Date.now() - minutes * 60000).toISOString()
    await page.route('**/api/ctf/challenges/web-rail-a', (route) => route.fulfill({ json: detail(a, {
      source: '사내 연습', sourceUrl: 'https://example.invalid/origin', publishedAt: '2026-11-20', explanation: '1. 첫 줄을 읽는다.',
      firstBlood: { name: '첫 회원', solvedAt: at(60 * 24 * 30) },
      recentSolvers: [{ name: '셋째', solvedAt: at(5) }, { name: '둘째', solvedAt: at(180) }, { name: '첫 회원', solvedAt: at(60 * 24 * 30) }],
    }) }))
    await page.route('**/api/ctf/challenges/crypto-rail-b', (route) => route.fulfill({ json: detail(b) }))
    await page.goto('/study/ctf/1')

    const rail = page.getByRole('complementary', { name: '문제 정보' })
    await expect(rail.getByText('웹 해킹', { exact: true })).toBeVisible()
    await expect(rail.getByText('3명', { exact: true })).toBeVisible()
    await expect(rail.getByRole('link', { name: /사내 연습/ })).toHaveAttribute('href', 'https://example.invalid/origin')
    await expect(rail.getByText('2026년 11월 20일')).toBeVisible()
    await expect(rail.getByRole('region', { name: 'First Blood' })).toContainText('첫 회원')
    await expect(rail.getByRole('region', { name: '최근 푼 사람' }).getByRole('listitem')).toHaveText([/셋째.*5분 전/, /둘째.*3시간 전/, /첫 회원/])
    await expect(rail.getByText('해결', { exact: true })).toBeVisible()
    await expect(rail.getByRole('link', { name: /관련 학습/ })).toHaveAttribute('href', '/study/web-hacking')
    // Flag entry is in the statement column, the rail is beside it (desktop) or under it (phone).
    const main = await page.locator('.pj-main').boundingBox()
    const flag = await page.getByLabel('찾은 플래그').boundingBox()
    const side = await rail.boundingBox()
    expect(flag.y).toBeGreaterThan(main.y)
    if (width >= 1200) expect(side.x).toBeGreaterThan(main.x + main.width - 1)
    else expect(side.y).toBeGreaterThan(flag.y)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)

    // Text clue: save as a file by keyboard.
    const download = page.waitForEvent('download')
    const button = page.getByRole('button', { name: 'notes.txt 내려받기' })
    await button.focus()
    await page.keyboard.press('Enter')
    expect((await download).suggestedFilename()).toBe('notes.txt')

    await page.screenshot({ path: `/private/tmp/claude-501/s/533426589858/scratchpad/learn/ctfrail/problem-${width}.png`, fullPage: false })
    const tabs = page.getByRole('navigation', { name: '문제 메뉴' })
    await tabs.getByRole('link', { name: '풀이' }).click()
    await expect(page.getByText('첫 줄을 읽는다.')).toBeVisible()
    await expect(page.getByText('푼 회원의 풀이 공유는 곧 열려요')).toBeVisible()
    await tabs.getByRole('link', { name: '질문' }).click()
    await expect(page.getByRole('button', { name: '질문 보기' })).toBeVisible()
    await page.screenshot({ path: `/private/tmp/claude-501/s/533426589858/scratchpad/learn/ctfrail/rail-${width}.png`, fullPage: true })

    // An unsolved challenge keeps the write-up closed and shows the empty first blood.
    await page.goto('/study/ctf/2/writeup')
    await expect(page.getByText('문제를 해결하면 풀이가 열려요')).toBeVisible()
    await expect(page.getByText('첫 줄을 읽는다.')).toHaveCount(0)
    await expect(page.getByRole('complementary', { name: '문제 정보' }).getByText('아직 아무도 못 풀었어요')).toBeVisible()
    await expect(page.getByRole('complementary', { name: '문제 정보' }).getByRole('region', { name: '최근 푼 사람' })).toHaveCount(0)
  })

  test(`solving opens the write-up and puts me in the rail without a reload at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await mockMember(page)
    let solved = false
    await page.unroute('**/api/ctf/progress')
    await page.route('**/api/ctf/progress', (route) => route.fulfill({ json: { solvedIds: solved ? ['crypto-rail-b'] : [] } }))
    await page.route('**/api/ctf/challenges/crypto-rail-b', (route) => route.fulfill({ json: detail(b, solved ? {
      explanation: '2. 키를 되돌린다.', firstBlood: { name: '홍길동', solvedAt: new Date().toISOString() }, recentSolvers: [{ name: '홍길동', solvedAt: new Date().toISOString() }],
    } : {}) }))
    await page.route('**/api/ctf/challenges/crypto-rail-b/submissions', (route) => { solved = true; return route.fulfill({ json: { correct: true, firstSolve: true } }) })
    await page.goto('/study/ctf/2')
    await page.getByLabel('찾은 플래그').fill('COMS{right_answer}')
    await page.getByRole('button', { name: '제출하고 확인' }).click()
    await expect(page.getByText('정답입니다. 첫 해결 기록을 저장했습니다.')).toBeVisible()
    await expect(page.getByRole('complementary', { name: '문제 정보' }).getByRole('region', { name: 'First Blood' })).toContainText('홍길동')
    await page.getByRole('navigation', { name: '문제 메뉴' }).getByRole('link', { name: '풀이' }).click()
    await expect(page.getByText('키를 되돌린다.')).toBeVisible()
  })

  test(`catalog sort and the nobody-solved chip at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await mockMember(page)
    await page.goto('/study/ctf')
    const titles = () => page.locator('.judge-table-title').allTextContents()
    await expect.poll(titles).toEqual(['가상 기록 A', '가상 암호 B', '가상 로그 C'])
    await expect(page.locator('.judge-table-solvers').first()).toHaveText('3명')
    await page.getByLabel('정렬').selectOption('newest')
    await expect.poll(titles).toEqual(['가상 로그 C', '가상 암호 B', '가상 기록 A'])
    await page.getByLabel('정렬').selectOption('solved')
    await expect.poll(titles).toEqual(['가상 기록 A', '가상 로그 C', '가상 암호 B'])
    await page.getByLabel('정렬').selectOption('fewest')
    await expect.poll(titles).toEqual(['가상 암호 B', '가상 로그 C', '가상 기록 A'])
    await expect(page).toHaveURL(/sort=fewest/)
    await page.getByLabel('아직 아무도 못 푼 문제').click()
    await expect(page).toHaveURL(/nobody=1/)
    await expect.poll(titles).toEqual(['가상 암호 B'])
    await expect(page).toHaveURL(/nobody=1/)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
    await page.screenshot({ path: `/private/tmp/claude-501/s/533426589858/scratchpad/learn/ctfrail/catalog-${width}.png`, fullPage: true })
  })
}
