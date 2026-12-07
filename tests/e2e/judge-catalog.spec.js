import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { asMember, mockOptionalApis } from './visualSupport.js'

test.use({ reducedMotion: 'reduce' })

test('catalog pages, number search and tier filtering survive direct links', async ({ page }, info) => {
  await mockOptionalApis(page)
  await page.goto('/study/algorithms?page=2')
  const list = page.getByRole('region', { name: '전체 문제' })
  await expect(list.locator('.judge-table-row')).toHaveCount(30)
  await expect(page.getByRole('button', { name: '2', exact: true })).toHaveAttribute('aria-current', 'page')
  await list.getByRole('searchbox', { name: '문제 검색' }).fill('1100')
  await expect(page).toHaveURL(/\?q=1100$/)
  await expect(list.locator('.judge-table-row')).toHaveCount(1)
  await page.reload()
  await expect(list.getByRole('searchbox', { name: '문제 검색' })).toHaveValue('1100')
  await list.getByRole('combobox', { name: '난이도' }).selectOption('gold')
  await expect(list.getByRole('status')).toHaveText(/\d+개 문제/)
  await list.getByRole('combobox', { name: '난이도' }).selectOption('12')
  await expect(page).toHaveURL(/tier=12/)
  await list.getByRole('searchbox', { name: '문제 검색' }).fill('')
  await expect(list.locator('.judge-table-row').first().getByLabel('COM’s 난도 골드 IV')).toBeVisible()
  await list.screenshot({ path: info.outputPath('judge-tier-filter.png') })
  await list.getByRole('button', { name: '초기화' }).click()
  await expect(list.locator('.judge-table-row')).toHaveCount(30)
})

test('catalog at phone width keeps actions and the next page usable', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockOptionalApis(page)
  await page.goto('/study/algorithms')
  const daily = page.getByRole('region', { name: '오늘의 문제' })
  const weekly = page.getByRole('region', { name: '주간 문제' })
  await expect(daily.getByRole('link', { name: /문제 풀기/ })).toBeVisible()
  await expect(weekly.getByRole('link', { name: /문제 풀기/ })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  const accessibility = await new AxeBuilder({ page }).include('.judge-catalog').withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(accessibility.violations.filter(({ impact }) => impact === 'serious' || impact === 'critical')).toEqual([])
  await page.screenshot({ path: info.outputPath('judge-catalog-mobile.png') })
  await page.getByRole('button', { name: '다음 페이지' }).click()
  await expect(page).toHaveURL(/page=2/)
})

test('member achievements reflect the verified judge record', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/study/api/progress', (route) => route.fulfill({ status: 200, json: {
    solved: [1001, 1100], solvedToday: 1, streak: 3,
  } }))
  await page.goto('/study/algorithms')
  const progress = page.getByRole('region', { name: '내 진행' })
  await expect(progress).toContainText('2문제를 풀었어요')
  await expect(progress).toContainText('오늘 1문제를 풀었고')
  await expect(progress).toContainText('3일 연속으로 풀고 있어요')
  await expect(progress.getByRole('button', { name: '기록 공유' })).toBeVisible()
  const list = page.getByRole('region', { name: '전체 문제' })
  await list.getByRole('combobox', { name: '해결 상태' }).selectOption('solved')
  await expect(list.locator('.judge-table-row')).toHaveCount(2)
})

test('catalog sorting, submission rates and likes survive a shared URL', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/study/api/club', (route) => {
    const { action } = route.request().postDataJSON()
    return route.fulfill({ json: action === 'vote-stats' ? { stats: {
      1001: { solved: 2, accepted: 1, wrong: 9, likes: 3 },
      1100: { solved: 5, accepted: 9, wrong: 1, likes: 7 },
    } } : { problems: [] } })
  })
  await page.goto('/study/algorithms?sort=solved')
  const list = page.getByRole('region', { name: '전체 문제' })
  await expect(list.locator('.judge-table-row').first()).toContainText('1100')
  await expect(list.locator('.judge-table-row').first()).toContainText('5명')
  await expect(list.locator('.judge-table-row').first().locator('.judge-table-rate')).toHaveText('90%')
  await list.getByRole('combobox', { name: '정렬' }).selectOption('wrong')
  await expect(page).toHaveURL(/sort=wrong/)
  await expect(list.locator('.judge-table-row').first()).toContainText('1001')
  await expect(list.locator('.judge-table-row').nth(2).locator('.judge-table-number')).toHaveText('1002')
  await list.getByRole('combobox', { name: '정렬' }).selectOption('likes')
  await expect(list.locator('.judge-table-row').first()).toContainText('1100')
  await expect(list.locator('.judge-table-row').nth(1)).toContainText('1001')
  await list.getByRole('combobox', { name: '정렬' }).selectOption('correct')
  await expect(list.locator('.judge-table-row').first()).toContainText('1100')
  await list.getByRole('combobox', { name: '정렬' }).selectOption('wrong')
  await page.reload()
  await expect(list.locator('.judge-table-row').first()).toContainText('1001')
})

test('a member can like a numbered problem and see the saved state', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  let liked = false
  await page.route('**/study/api/club', (route) => {
    const body = route.request().postDataJSON()
    if (body.action === 'answer-list') return route.fulfill({ json: { published: [], canManage: false } })
    if (body.action === 'vote-like') {
      liked = body.liked
      return route.fulfill({ json: { likes: liked ? 3 : 2, liked } })
    }
    if (body.action === 'vote-stats') return route.fulfill({ json: { stats: { 1100: {
      solved: 4, accepted: 5, wrong: 2, likes: liked ? 3 : 2, liked,
    } } } })
    if (body.action === 'vote-get') return route.fulfill({ json: { count: 0, median: null, ownVote: null, canVote: false } })
    return route.fulfill({ json: { problems: [] } })
  })
  await page.goto('/study/algorithms/1100')
  const like = page.getByRole('button', { name: '좋아요 2' })
  await expect(like).toBeEnabled()
  await like.click()
  await expect(page.getByRole('button', { name: '좋아요 3' })).toHaveAttribute('aria-pressed', 'true')
  await page.reload()
  await expect(page.getByRole('button', { name: '좋아요 3' })).toHaveAttribute('aria-pressed', 'true')
})

test('algorithm favorites: star in the catalog and the problem header, and a favorites-only filter', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.goto('/study/algorithms?q=1100')
  const list = page.getByRole('region', { name: '전체 문제' })
  const star = list.getByRole('button', { name: /^1100번 .* 즐겨찾기$/ })
  await expect(star).toHaveAttribute('aria-pressed', 'false')
  expect((await star.boundingBox()).height).toBeGreaterThanOrEqual(44)
  await star.click()
  await expect(star).toHaveAttribute('aria-pressed', 'true')
  await list.getByRole('searchbox', { name: '문제 검색' }).fill('')
  await list.getByLabel(/즐겨찾기만/).click()
  await expect(list.getByLabel(/즐겨찾기만/)).toBeChecked()
  await expect(page).toHaveURL(/fav=1/)
  await expect(list.locator('.judge-table-row')).toHaveCount(1)
  await page.goto('/study/algorithms/1100')
  await expect(page.getByRole('button', { name: /^1100번 .* 즐겨찾기$/ })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: /^1100번 .* 즐겨찾기$/ }).click()
  await expect(page.getByRole('button', { name: /^1100번 .* 즐겨찾기$/ })).toHaveAttribute('aria-pressed', 'false')
})

test('three verified votes replace the tier in the catalog filter and the problem header', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/study/api/club', (route) => {
    const { action } = route.request().postDataJSON()
    if (action === 'vote-stats') return route.fulfill({ json: { stats: { 1100: { solved: 3, accepted: 3, wrong: 0, votes: 3, votedTier: 21 } } } })
    if (action === 'answer-list') return route.fulfill({ json: { published: [], canManage: false } })
    if (action === 'vote-get') return route.fulfill({ json: { count: 3, median: 21, ownVote: null, canVote: false } })
    return route.fulfill({ json: { problems: [] } })
  })
  await page.goto('/study/algorithms?tier=diamond&q=1100')
  const list = page.getByRole('region', { name: '전체 문제' })
  await expect(list.locator('.judge-table-row')).toHaveCount(1)
  await expect(list.getByLabel('동아리 투표 3명 중간값 다이아몬드 V')).toContainText('투표')
  await page.goto('/study/algorithms/1100')
  await expect(page.locator('.pj-head').getByLabel('동아리 투표 3명 중간값 다이아몬드 V')).toBeVisible()
})
