import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { asMember, mockOptionalApis, trackRequests } from './visualSupport.js'

const web = { id: 'web-session-order', title: '세션 기록 읽기', category: 'WEB', difficulty: 'BEGINNER', points: 100, summary: '가상 요청 기록을 순서대로 확인합니다.', solvedCount: 2, tier: 3 }
const app = { id: 'app-state-review', title: '앱 상태 흐름', category: 'APP', difficulty: 'ADVANCED', points: 300, summary: '가상 앱 이벤트를 비교합니다.', solvedCount: 0, tier: 14 }

test('guest browses CTF categories without requesting member challenge data', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await mockOptionalApis(page)
  await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: [web, app] }))
  const privateRequests = trackRequests(page, /\/api\/ctf\/(progress|challenges\/[^/]+(?:\/submissions)?)/)
  await page.goto('/study/ctf')
  await expect(page.getByRole('heading', { name: 'CTF 문제실', exact: true })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: '2개 문제 · 2개 표시' })).toBeVisible()
  await page.getByRole('combobox', { name: '티어' }).selectOption('gold')
  await expect(page.getByRole('link', { name: '앱 상태 흐름' })).toBeVisible()
  await expect(page.locator('.ctf-card').first().locator('.judge-tier')).toHaveText('골드 II')
  await expect(page.getByRole('link', { name: '세션 기록 읽기' })).toHaveCount(0)
  await page.getByRole('combobox', { name: '티어' }).selectOption('')
  await page.getByLabel('분야').selectOption('APP')
  await expect(page.getByRole('link', { name: '앱 상태 흐름' })).toBeVisible()
  await expect(page.getByRole('link', { name: '세션 기록 읽기' })).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
  await page.getByRole('link', { name: '앱 상태 흐름' }).click()
  await expect(page).toHaveURL(/category=APP/)
  await expect(page.locator('[data-members-gate]')).toBeVisible()
  const guestA11y = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(guestA11y.violations.filter((item) => ['serious', 'critical'].includes(item.impact))).toEqual([])
  await page.locator('.ctf-back').click()
  await expect(page.getByLabel('분야')).toHaveValue('APP')
  expect(privateRequests).toEqual([])
})

test('member filters, reads artifacts, submits and restores solved state', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockOptionalApis(page)
  await asMember(page)
  const solved = new Set()
  const list = () => [web, { ...app, solvedCount: solved.size }]
  let submissions = 0
  await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: list() }))
  await page.route('**/api/ctf/progress', (route) => route.fulfill({ json: { solvedIds: [...solved] } }))
  await page.route('**/api/ctf/challenges/app-state-review', (route) => route.fulfill({ json: {
    challenge: app, briefing: '가상 앱 상태를 확인하세요.', hint: '로그의 첫 행을 보세요.', flagFormat: 'COMS{...}',
    artifacts: [{ name: 'timeline.txt', content: '1. login\n2. review' }],
  } }))
  await page.route('**/api/ctf/challenges/app-state-review/solvers', (route) => route.fulfill({
    json: solved.size ? [{ name: '가상 회원', solvedAt: '2026-12-07T17:00:00' }] : [],
  }))
  await page.route('**/api/ctf/challenges/app-state-review/submissions', (route) => {
    submissions += 1
    const firstSolve = !solved.has(app.id)
    const correct = route.request().postDataJSON().flag === 'COMS{review}'
    if (correct) solved.add(app.id)
    return route.fulfill({ json: { correct, firstSolve: correct && firstSolve } })
  })

  await page.goto('/study/ctf')
  await page.getByLabel('분야').selectOption('APP')
  await page.getByLabel('정렬').selectOption('points')
  await page.getByRole('link', { name: app.title }).click()
  await expect(page).toHaveURL(/category=APP/)
  await expect(page.getByRole('heading', { name: app.title })).toBeVisible()
  await expect(page.getByRole('region', { name: 'timeline.txt 자료' }).locator('pre')).toContainText('2. review')
  await page.locator('.ctf-artifact pre').focus()
  await expect(page.locator('.ctf-artifact pre')).toBeFocused()
  const memberA11y = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(memberA11y.violations.filter((item) => ['serious', 'critical'].includes(item.impact))).toEqual([])
  await page.getByText('힌트 보기').click()
  await expect(page.getByText('로그의 첫 행을 보세요.')).toBeVisible()
  await page.getByLabel('찾은 플래그').fill('COMS{incorrect}')
  await page.getByRole('button', { name: '제출하고 확인' }).click()
  await expect(page.getByRole('status').filter({ hasText: '플래그가 맞지 않습니다.' })).toBeVisible()
  await page.getByLabel('찾은 플래그').fill('COMS{review}')
  await expect(page.locator('.ctf-solvers')).toContainText('아직 푼 사람이 없어요')
  await page.getByRole('button', { name: '제출하고 확인' }).click()
  await expect(page.getByText('✓ 해결한 문제')).toBeVisible()
  expect(submissions).toBe(2)
  // The solver list refreshes after the first solve, the first name marked as the first solve.
  const solvers = page.getByRole('region', { name: /푼 사람/ })
  await expect(solvers.getByRole('listitem')).toHaveCount(1)
  await expect(solvers.getByRole('listitem').first()).toContainText('첫 해결')
  await expect(solvers.getByRole('listitem').first()).toContainText('가상 회원')
  await page.reload()
  await expect(page.getByText('✓ 해결한 문제')).toBeVisible()
  await page.locator('.ctf-back').click()
  await expect(page.getByLabel('분야')).toHaveValue('APP')
  await page.locator('.ctf-filters label', { hasText: '상태' }).locator('select').selectOption('solved')
  await expect(page.getByRole('link', { name: app.title })).toBeVisible()
  await expect(page.getByRole('link', { name: web.title })).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
})

test('catalog reveals more challenges and preserves that place after opening one', async ({ page }) => {
  await mockOptionalApis(page)
  const challenges = Array.from({ length: 30 }, (_, index) => ({
    ...web, id: `web-${index + 1}`, title: `기록 ${index + 1}`, solvedCount: index,
  }))
  await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: challenges }))
  await page.goto('/study/ctf')
  await expect(page.locator('.ctf-card')).toHaveCount(24)
  await page.getByRole('button', { name: '문제 더 보기' }).click()
  await expect(page.locator('.ctf-card')).toHaveCount(30)
  await expect(page).toHaveURL(/shown=48/)
  await page.getByRole('link', { name: '기록 30', exact: true }).click()
  await expect(page).toHaveURL(/shown=48/)
  await page.locator('.ctf-back').click()
  await expect(page).toHaveURL(/shown=48/)
  await expect(page.locator('.ctf-card')).toHaveCount(30)
  await expect(page.getByRole('status').filter({ hasText: '30개 문제 · 30개 표시' })).toBeVisible()
})
