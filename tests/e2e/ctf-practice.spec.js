import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { asMember, mockOptionalApis, trackRequests } from './visualSupport.js'

const web = { id: 'web-session-order', number: 1, title: '세션 기록 읽기', category: 'WEB', difficulty: 'BEGINNER', points: 100, summary: '가상 요청 기록을 순서대로 확인합니다.', solvedCount: 2, tier: 3 }
const app = { id: 'app-state-review', number: 2, title: '앱 상태 흐름', category: 'APP', difficulty: 'ADVANCED', points: 300, summary: '가상 앱 이벤트를 비교합니다.', solvedCount: 0, tier: 14 }

test('guest browses CTF categories without requesting member challenge data', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await mockOptionalApis(page)
  await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: [web, app] }))
  const privateRequests = trackRequests(page, /\/api\/ctf\/(progress|challenges\/[^/]+(?:\/submissions)?)/)
  await page.goto('/study/ctf')
  await expect(page.getByRole('heading', { name: 'CTF 문제실', exact: true })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: '2개 문제' })).toBeVisible()
  await page.getByRole('button', { name: /^조건/ }).click()
  await page.getByRole('combobox', { name: '난이도' }).selectOption('gold')
  await expect(page.locator('.judge-catalog-list').getByRole('link', { name: '앱 상태 흐름' })).toBeVisible()
  await expect(page.locator('.judge-table-item').first().locator('.judge-tier')).toHaveText('골드 II')
  await expect(page.locator('.judge-catalog-list').getByRole('link', { name: '세션 기록 읽기' })).toHaveCount(0)
  await page.getByRole('combobox', { name: '난이도' }).selectOption('')
  await page.getByLabel('분야').selectOption('APP')
  await expect(page.locator('.judge-catalog-list').getByRole('link', { name: '앱 상태 흐름' })).toBeVisible()
  await expect(page.locator('.judge-catalog-list').getByRole('link', { name: '세션 기록 읽기' })).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
  await page.locator('.judge-catalog-list').getByRole('link', { name: '앱 상태 흐름' }).click()
  await expect(page).toHaveURL(/\/study\/ctf\/2\?category=APP/)
  await expect(page.locator('[data-members-gate]')).toBeVisible()
  const guestA11y = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(guestA11y.violations.filter((item) => ['serious', 'critical'].includes(item.impact))).toEqual([])
  await page.locator('.pj-back').click()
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
  await page.getByRole('button', { name: /^조건/ }).click()
  await page.getByLabel('분야').selectOption('APP')
  await expect(page).toHaveURL(/category=APP/)
  await expect(page.locator('.judge-catalog-list').getByRole('link', { name: web.title })).toHaveCount(0)
  await page.getByLabel('정렬').selectOption('recommended')
  await page.locator('.judge-catalog-list').getByRole('link', { name: app.title }).click()
  await expect(page).toHaveURL(/\/study\/ctf\/2\?.*category=APP/)
  await expect(page.getByRole('heading', { name: app.title })).toBeVisible()
  await expect(page.getByText('문제 2번')).toBeVisible()
  // 글 자료도 파일로 받는다(명세 변경: 사용자 요청 "파일 다운으로"). 복사 버튼은 없다.
  const timeline = page.getByRole('region', { name: '첨부 파일' }).getByRole('listitem').filter({ hasText: 'timeline.txt' })
  await expect(timeline.getByRole('button', { name: /복사/ })).toHaveCount(0)
  await expect(timeline.getByText('SHA-256')).toHaveCount(0)
  const [download] = await Promise.all([page.waitForEvent('download'), timeline.getByRole('button', { name: 'timeline.txt 내려받기' }).click()])
  expect(download.suggestedFilename()).toBe('timeline.txt')
  expect(readFileSync(await download.path(), 'utf8')).toContain('2. review')
  const preview = timeline.getByLabel('timeline.txt 내용')
  await expect(preview).toBeHidden()
  await timeline.getByText('미리 보기').click()
  await expect(preview).toContainText('2. review')
  await preview.focus()
  await expect(preview).toBeFocused()
  const memberA11y = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(memberA11y.violations.filter((item) => ['serious', 'critical'].includes(item.impact))).toEqual([])
  await page.getByText('힌트 보기').click()
  await expect(page.getByText('로그의 첫 행을 보세요.')).toBeVisible()
  await page.getByLabel('찾은 플래그').fill('COMS{incorrect}')
  await page.getByRole('button', { name: '제출하고 확인' }).click()
  await expect(page.getByRole('status').filter({ hasText: '플래그가 맞지 않습니다.' })).toBeVisible()
  const tabs = page.getByRole('navigation', { name: '문제 메뉴' })
  await page.getByLabel('찾은 플래그').fill('COMS{draft}')
  await tabs.getByRole('link', { name: '푼 사람' }).click()
  await expect(page.locator('.ctf-solvers')).toContainText('아직 푼 사람이 없어요')
  await tabs.getByRole('link', { name: '문제', exact: true }).click()
  // Switching the view tab keeps the workspace mounted: the typed flag survives.
  await expect(page.getByLabel('찾은 플래그')).toHaveValue('COMS{draft}')
  await page.getByLabel('찾은 플래그').fill('COMS{review}')
  await page.getByRole('button', { name: '제출하고 확인' }).click()
  await expect(page.getByRole('complementary', { name: '문제 정보' }).getByText('해결', { exact: true })).toBeVisible()
  expect(submissions).toBe(2)
  // The 푼 사람 tab refreshes after the first solve, the first name marked as the first solve.
  await page.getByRole('navigation', { name: '문제 메뉴' }).getByRole('link', { name: '푼 사람' }).click()
  await expect(page).toHaveURL(/\/study\/ctf\/2\/solvers\?/)
  const solvers = page.getByRole('region', { name: /푼 사람/ })
  await expect(solvers.getByRole('listitem')).toHaveCount(1)
  await expect(solvers.getByRole('listitem').first()).toContainText('첫 해결')
  await expect(solvers.getByRole('listitem').first()).toContainText('가상 회원')
  await page.getByRole('navigation', { name: '문제 메뉴' }).getByRole('link', { name: '문제', exact: true }).click()
  await page.reload()
  await expect(page.getByRole('complementary', { name: '문제 정보' }).getByText('해결', { exact: true })).toBeVisible()
  await page.locator('.pj-back').click()
  await expect(page.getByLabel('분야')).toHaveValue('APP')
  await page.getByRole('button', { name: /^조건/ }).click()
  await page.locator('.judge-catalog-filters label', { hasText: '해결 상태' }).locator('select').selectOption('solved')
  await expect(page.locator('.judge-catalog-list').getByRole('link', { name: app.title })).toBeVisible()
  await expect(page.locator('.judge-catalog-list').getByRole('link', { name: web.title })).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
})

test('catalog pages by number, keeps the page after opening a row, and ignores the old shown param', async ({ page }) => {
  await mockOptionalApis(page)
  const challenges = Array.from({ length: 30 }, (_, index) => ({
    ...web, id: `web-${index + 1}`, number: index + 1, title: `기록 ${index + 1}`, solvedCount: index,
  }))
  await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: challenges }))
  await page.goto('/study/ctf?sort=number&shown=48')
  await expect(page.locator('.judge-table-item')).toHaveCount(24)
  await expect(page).not.toHaveURL(/shown=/)
  await expect(page.getByRole('button', { name: '문제 더 보기' })).toHaveCount(0)
  const pages = page.getByRole('navigation', { name: '문제 목록 페이지' })
  await expect(pages.getByRole('button', { name: '1', exact: true })).toHaveAttribute('aria-current', 'page')
  await pages.getByRole('button', { name: '2', exact: true }).click()
  await expect(page).toHaveURL(/page=2/)
  await expect(page.locator('.judge-table-item')).toHaveCount(6)
  await expect(page.locator('.judge-table-number').first()).toHaveText('25')
  await page.locator('.judge-catalog-list').getByRole('link', { name: /기록 30/ }).click()
  await expect(page).toHaveURL(/\/study\/ctf\/30\?.*page=2/)
  await page.locator('.pj-back').click()
  await expect(page).toHaveURL(/page=2/)
  await expect(page.locator('.judge-table-item')).toHaveCount(6)
  // Changing a filter returns to the first page.
  await page.getByRole('searchbox', { name: '문제 검색' }).fill('기록')
  await expect(page).not.toHaveURL(/page=/)
  await expect(page).toHaveURL(/sort=number/)
})

test('the whole catalog row opens the challenge, not just the title', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: [web, app] }))
  await page.route('**/api/ctf/progress', (route) => route.fulfill({ json: { solvedIds: [] } }))
  await page.goto('/study/ctf')
  const row = page.locator('.judge-table-item', { hasText: app.title })
  await expect(row.locator('a.judge-table-row')).toContainText('0명')
  await expect(row.locator('a.judge-table-row')).not.toContainText('300점')
  await row.locator('.judge-table-number').click()
  await expect(page).toHaveURL(/\/study\/ctf\/2$/)
  await page.goBack()
  // The star is a separate control: starring does not open the row.
  await row.getByRole('button', { name: /즐겨찾기/ }).click()
  await expect(page).toHaveURL(/\/study\/ctf$/)
  await expect(row.getByRole('button', { name: /즐겨찾기/ })).toHaveAttribute('aria-pressed', 'true')
})

test('a challenge opens by number, and an old id URL redirects to its number', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  const detailUrls = []
  await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: [web, app] }))
  await page.route('**/api/ctf/progress', (route) => route.fulfill({ json: { solvedIds: [] } }))
  await page.route('**/api/ctf/challenges/*/solvers', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/ctf/challenges/app-state-review', (route) => {
    detailUrls.push(route.request().url())
    return route.fulfill({ json: { challenge: app, briefing: '번호로 연 문제입니다.', hint: '힌트', flagFormat: 'COMS{...}', artifacts: [] } })
  })
  await page.goto('/study/ctf/2')
  await expect(page.getByRole('heading', { name: app.title })).toBeVisible()
  await expect(page.getByText('번호로 연 문제입니다.')).toBeVisible()
  expect(detailUrls.length).toBeGreaterThan(0)
  expect(detailUrls.every((url) => url.endsWith('/api/ctf/challenges/app-state-review'))).toBe(true)

  await page.goto('/study/ctf/app-state-review?category=APP')
  await expect(page).toHaveURL(/\/study\/ctf\/2\?category=APP$/)
  await expect(page.getByRole('heading', { name: app.title })).toBeVisible()
  await page.goto('/study/ctf/app-state-review/solvers?tier=gold')
  await expect(page).toHaveURL(/\/study\/ctf\/2\/solvers\?tier=gold$/)
  await expect(page.getByRole('region', { name: /푼 사람/ })).toBeVisible()
})

test('without challenge numbers the catalog and detail still work by id', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  const old = [web, app].map((item) => ({ ...item, number: undefined }))
  await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: old }))
  await page.route('**/api/ctf/progress', (route) => route.fulfill({ json: { solvedIds: [] } }))
  await page.route('**/api/ctf/challenges/*/solvers', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/ctf/challenges/app-state-review', (route) => route.fulfill({ json: {
    challenge: old[1], briefing: '번호 없는 문제입니다.', hint: '힌트', flagFormat: 'COMS{...}', artifacts: [],
  } }))
  await page.goto('/study/ctf')
  await expect(page.locator('a.judge-table-row', { hasText: app.title })).toHaveAttribute('href', '/study/ctf/app-state-review')
  await page.locator('.judge-catalog-list').getByRole('link', { name: /앱 상태 흐름/ }).click()
  await expect(page).toHaveURL(/\/study\/ctf\/app-state-review$/)
  await expect(page.getByText('번호 없는 문제입니다.')).toBeVisible()
  await expect(page.getByText(/문제 \d+번/)).toHaveCount(0)
  // Without numbers the default order stays easy-first: the Bronze web challenge precedes the Gold app one.
  await expect(page.getByRole('navigation', { name: '이전·다음 문제' }).getByRole('link', { name: /이전 문제/ })).toHaveAttribute('href', '/study/ctf/web-session-order')
})

test('the CTF workspace is centered with a capped width on a 1920px window', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 })
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: [web, app] }))
  await page.route('**/api/ctf/progress', (route) => route.fulfill({ json: { solvedIds: [] } }))
  await page.route('**/api/ctf/challenges/*/solvers', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/ctf/challenges/app-state-review', (route) => route.fulfill({ json: {
    challenge: app, briefing: '가상 앱 상태를 확인하세요.', hint: '힌트', flagFormat: 'COMS{...}', artifacts: [{ name: 'a.txt', content: 'x' }],
  } }))
  await page.goto('/study/ctf/2')
  const ws = page.locator('.pj-body')
  await expect(page.getByRole('complementary', { name: '문제 정보' })).toBeVisible()
  const box = await ws.boundingBox()
  expect(box.width).toBeLessThanOrEqual(1480)
  expect(Math.abs(box.x - (1920 - box.x - box.width))).toBeLessThanOrEqual(2)
  // The info rail sits to the right of the briefing, level with it.
  const left = await page.locator('.pj-main').boundingBox()
  const right = await page.getByRole('complementary', { name: '문제 정보' }).boundingBox()
  expect(right.x).toBeGreaterThan(left.x + left.width - 1)
  expect(Math.abs(right.y - left.y)).toBeLessThan(60)
  // The tier badge sits beside the title in the header.
  const title = await page.getByRole('heading', { name: app.title }).boundingBox()
  const tier = await page.locator('.pj-head .judge-tier').boundingBox()
  expect(tier.x - (title.x + title.width)).toBeLessThan(160)
})

test('catalog and workspace do not overflow on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: [web, app] }))
  await page.route('**/api/ctf/progress', (route) => route.fulfill({ json: { solvedIds: [] } }))
  await page.route('**/api/ctf/challenges/*/solvers', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/ctf/challenges/app-state-review', (route) => route.fulfill({ json: {
    challenge: app, briefing: '가상 앱 상태를 확인하세요.', hint: '힌트', flagFormat: 'COMS{...}', artifacts: [{ name: 'a.txt', content: 'x'.repeat(300) }],
  } }))
  await page.goto('/study/ctf')
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
  await page.locator('.judge-catalog-list').getByRole('link', { name: /앱 상태 흐름/ }).click()
  await expect(page.getByLabel('찾은 플래그')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
})

test('the catalog defaults to number order and filters favorites with the same checkbox as the algorithm list', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  const items = [
    { ...web, id: 'c', number: 3, title: '셋째', tier: 9 },
    { ...web, id: 'a', number: 1, title: '첫째', tier: 12 },
    { ...web, id: 'b', number: 2, title: '둘째', tier: 1 },
  ]
  await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: items }))
  await page.route('**/api/ctf/progress', (route) => route.fulfill({ json: { solvedIds: [] } }))
  await page.goto('/study/ctf')
  await expect(page.locator('.judge-table-number')).toHaveText(['1', '2', '3'])
  await expect(page.getByLabel('정렬')).toHaveValue('number')
  await expect(page.getByRole('button', { name: '초기화' })).toHaveCount(0)
  await page.getByLabel('정렬').selectOption('recommended')
  await expect(page.locator('.judge-table-number')).toHaveText(['2', '3', '1'])
  await page.getByLabel('정렬').selectOption('number')
  await expect(page.locator('.judge-catalog-filters select option', { hasText: /^즐겨찾기$/ })).toHaveCount(0)
  await page.locator('.judge-table-item', { hasText: '둘째' }).getByRole('button', { name: /즐겨찾기/ }).click()
  await page.getByLabel(/즐겨찾기만/).click()
  await expect(page).toHaveURL(/fav=1/)
  await expect(page.locator('.judge-table-item')).toHaveCount(1)
  await expect(page.getByLabel(/즐겨찾기만 \(1\)/)).toBeChecked()
  // An old status=favorite link becomes the checkbox.
  await page.goto('/study/ctf?status=favorite')
  await expect(page).toHaveURL(/fav=1/)
  await expect(page).not.toHaveURL(/status=/)
  await expect(page.getByLabel(/즐겨찾기만/)).toBeChecked()
  await expect(page.locator('.judge-table-item')).toHaveCount(1)
})

test('prev/next keep category, tier and sort after solving drops the challenge from a status filter', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  const solved = new Set()
  const items = [
    { ...web, id: 'w1', number: 1, title: '웹 하나' },
    { ...app, id: 'a1', number: 2, title: '앱 하나' },
    { ...app, id: 'a2', number: 3, title: '앱 둘' },
    { ...web, id: 'w2', number: 4, title: '웹 둘' },
    { ...app, id: 'a3', number: 5, title: '앱 셋' },
  ]
  await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: items }))
  await page.route('**/api/ctf/progress', (route) => route.fulfill({ json: { solvedIds: [...solved] } }))
  await page.route('**/api/ctf/challenges/*/solvers', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/ctf/challenges/a2', (route) => route.fulfill({ json: {
    challenge: items[2], briefing: '둘', hint: '힌트', flagFormat: 'COMS{...}', artifacts: [],
  } }))
  await page.route('**/api/ctf/challenges/a2/submissions', (route) => { solved.add('a2'); return route.fulfill({ json: { correct: true, firstSolve: true } }) })
  await page.goto('/study/ctf/3?category=APP&status=unsolved')
  const step = page.getByRole('navigation', { name: '이전·다음 문제' })
  await expect(step.getByRole('link', { name: /다음 문제/ })).toHaveAttribute('href', '/study/ctf/5?category=APP&status=unsolved')
  await page.getByLabel('찾은 플래그').fill('COMS{x}')
  await page.getByRole('button', { name: '제출하고 확인' }).click()
  await expect(page.getByRole('complementary', { name: '문제 정보' }).getByText('해결', { exact: true })).toBeVisible()
  // The solved challenge left the unsolved filter, but the next link stays inside APP, without the status filter.
  await expect(step.getByRole('link', { name: /다음 문제/ })).toHaveAttribute('href', '/study/ctf/5?category=APP')
  await expect(step.getByRole('link', { name: /이전 문제/ })).toHaveAttribute('href', '/study/ctf/2?category=APP')
})

test('the catalog search matches the number by prefix', async ({ page }) => {
  await mockOptionalApis(page)
  const items = [2, 10, 11, 12].map((number) => ({ ...web, id: `n${number}`, number, title: `문제 ${'가나다라'[[2, 10, 11, 12].indexOf(number)]}` }))
  await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: items }))
  await page.goto('/study/ctf')
  const search = page.getByRole('searchbox', { name: '문제 검색' })
  await expect(search).toHaveAttribute('placeholder', '번호, 제목, 주제')
  await search.fill('1')
  await expect(page.locator('.judge-table-number')).toHaveText(['10', '11', '12'])
  await search.fill('#10')
  await expect(page.locator('.judge-table-number')).toHaveText(['10'])
  // Like the algorithm list, an exact number match wins over prefix matches.
  await search.fill('2')
  await expect(page.locator('.judge-table-number')).toHaveText(['2'])
})
