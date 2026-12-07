import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { asMember, mockOptionalApis } from './visualSupport.js'

const sha = 'a'.repeat(64)
const challenge = { id: 'reversing-file-demo', number: 7, title: '내려받는 문제', category: 'REVERSING', difficulty: 'BEGINNER', points: 100, summary: '가상 첨부 파일을 확인합니다.', solvedCount: 0, tier: 3 }

test('a challenge lists its attachments with a download link, hash copy and an executable warning', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: [challenge] }))
  await page.route('**/api/ctf/progress', (route) => route.fulfill({ json: { solvedIds: [] } }))
  await page.route('**/api/ctf/challenges/reversing-file-demo', (route) => route.fulfill({ json: {
    challenge, briefing: '가상 파일을 확인하세요.', hint: '문자열을 보세요.', flagFormat: 'COMS{...}', artifacts: [],
    attachments: [{ name: 'crackme.elf', size: 2048, sha256: sha }, { name: 'notes.txt', size: 12, sha256: 'b'.repeat(64) }],
  } }))
  await page.route('**/api/ctf/challenges/reversing-file-demo/solvers', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/ctf/challenges/reversing-file-demo/files/crackme.elf', (route) => route.fulfill({
    status: 200, body: 'ELF-bytes', headers: { 'content-type': 'application/octet-stream', 'content-disposition': "attachment; filename*=UTF-8''crackme.elf" },
  }))

  await page.goto('/study/ctf/7?category=REVERSING')
  const files = page.getByRole('region', { name: '첨부 파일' })
  await expect(files.getByText('crackme.elf')).toBeVisible()
  await expect(files.getByText('2.0 KB')).toBeVisible()
  await expect(files.getByText(sha)).toBeVisible()
  await expect(files.getByRole('note')).toContainText('신뢰할 수 없는 환경에서 실행하지 마세요')
  const link = files.getByRole('link', { name: '내려받기' }).first()
  await expect(link).toHaveAttribute('href', '/api/ctf/challenges/reversing-file-demo/files/crackme.elf')
  await expect(link).toHaveAttribute('download', 'crackme.elf')
  const [download] = await Promise.all([page.waitForEvent('download'), link.click()])
  expect(download.suggestedFilename()).toBe('crackme.elf')
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
  const a11y = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(a11y.violations.filter((item) => ['serious', 'critical'].includes(item.impact))).toEqual([])
})
