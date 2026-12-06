import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { asMember, mockOptionalApis } from './visualSupport.js'

const tracks = [
  ['sqld', 'SQLD', 18],
  ['engineer', '정보처리기사', 18],
  ['computer-2', '컴퓨터활용능력 2급', 18],
  ['computer-1', '컴퓨터활용능력 1급', 18],
  ['security-engineer', '정보보안기사', 18],
  ['it-technician', '프로그래밍기능사 (구 정보처리기능사)', 12],
  ['it-industrial', '정보처리산업기사', 12],
  ['security-industrial', '정보보안산업기사', 12],
  ['network-2', '네트워크관리사 2급', 12],
  ['linux-2', '리눅스마스터 2급', 12],
]

test('each certification has distinct study material, written practice and practical work', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockOptionalApis(page)
  await asMember(page)
  await page.goto('/study/certifications')
  await expect(page.locator('.cert-catalog li')).toHaveCount(tracks.length)

  for (const [id, title, questions] of tracks) {
    await page.goto(`/study/certifications/${id}`)
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
    await expect(page.getByRole('region', { name: '학습 자료' }).locator('.cert-sections article').first()).toBeVisible()
    await page.getByRole('button', { name: '필기 연습' }).click()
    await expect(page.locator('.study-practice-step')).toContainText(`1 / ${questions}`)
    await page.getByRole('button', { name: '실무 연습' }).click()
    await expect(page.locator('.cert-practical')).toHaveCount(3)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), id).toBe(0)
  }
})

test('spreadsheet work checks calculated values and formulas', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockOptionalApis(page)
  await asMember(page)
  await page.goto('/study/certifications/computer-2')
  await page.getByRole('button', { name: '실무 연습' }).click()
  const count = page.locator('.cert-practical').filter({ hasText: '조건에 맞는 값 세기' })
  await count.getByLabel('결과 입력').fill('2')
  await count.getByRole('button', { name: '결과 확인' }).click()
  await expect(count.getByRole('status')).toContainText('다시 확인해 보세요')
  await count.getByLabel('결과 입력').fill('3')
  await count.getByRole('button', { name: '결과 확인' }).click()
  await expect(count.getByRole('status')).toContainText('맞았습니다')
  const formula = page.locator('.cert-practical').filter({ hasText: '조건 함수 쓰기' })
  await formula.getByLabel('결과 입력').fill(' =if( B2 >= 80, "통과", "재학습" ) ')
  await formula.getByRole('button', { name: '결과 확인' }).click()
  await expect(formula.getByRole('status')).toContainText('맞았습니다')
  const scan = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(scan.violations.filter((violation) => ['serious', 'critical'].includes(violation.impact))).toEqual([])
})

test('visitors see the membership guide for certification materials', async ({ page }) => {
  await mockOptionalApis(page)
  await page.goto('/study/certifications/security-engineer')
  await expect(page.locator('[data-members-gate]')).toBeVisible()
  await expect(page.getByText('시스템 보안', { exact: true })).toHaveCount(0)
})
