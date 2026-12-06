import { expect, test } from '@playwright/test'
import { mockOptionalApis } from './visualSupport.js'

test('visitors can filter the external metadata catalog without signing in', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await mockOptionalApis(page)
  const problems = Array.from({ length: 30 }, (_, i) => ({
    id: `${1000 + i}-A`, name: `Algorithm ${i + 1}`,
    rating: i < 15 ? 900 : 1700,
    tags: i % 2 ? ['dp'] : ['implementation'],
    url: `https://codeforces.com/problemset/problem/${1000 + i}/A`,
  }))
  await page.route('**/api/study/algorithms/external', (route) => route.fulfill({
    json: { source: 'Codeforces', updatedAt: null, snapshot: true, problems },
  }))

  await page.goto('/study/algorithms/external')
  await expect(page.getByRole('heading', { name: '외부 알고리즘 문제' })).toBeVisible()
  await expect(page.getByText('기본 문제 목록')).toBeVisible()
  await expect(page.locator('.external-algorithm-list li')).toHaveCount(24)
  await page.getByRole('button', { name: '다음' }).click()
  await expect(page.locator('.external-algorithm-list li')).toHaveCount(6)
  await page.getByLabel('평점').selectOption('1600')
  await expect(page.getByRole('status').filter({ hasText: '15개 문제' })).toBeVisible()
  await page.getByLabel('태그').selectOption('dp')
  await expect(page.locator('.external-algorithm-list li')).toHaveCount(8)
  await expect(page.locator('.external-algorithm-list li').first().getByRole('link')).toHaveAttribute('href', /^https:\/\/codeforces.com\/problemset\/problem\/\d+\/A$/)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
})
