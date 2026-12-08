import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { asMember, mockOptionalApis } from './visualSupport.js'

const sha = 'a'.repeat(64)
const challenge = { id: 'reversing-file-demo', number: 7, title: '내려받는 문제', category: 'REVERSING', difficulty: 'BEGINNER', points: 100, summary: '가상 첨부 파일을 확인합니다.', solvedCount: 0, tier: 3 }

test('a challenge lists its attachments with a download button, hash copy and an executable warning', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: [challenge] }))
  await page.route('**/api/ctf/progress', (route) => route.fulfill({ json: { solvedIds: [] } }))
  await page.route('**/api/ctf/challenges/reversing-file-demo', (route) => route.fulfill({ json: {
    challenge, briefing: '가상 파일을 확인하세요.', hint: '문자열을 보세요.', flagFormat: 'COMS{...}', artifacts: [{ name: 'strings.txt', content: `0x0040 ${'xy'.repeat(200)}` }, { name: 'notes.txt', content: 'artifact copy' }],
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
  const [request, download] = await Promise.all([
    page.waitForRequest('**/api/ctf/challenges/reversing-file-demo/files/crackme.elf'),
    page.waitForEvent('download'),
    files.getByRole('button', { name: 'crackme.elf 내려받기' }).click(),
  ])
  expect(request.method()).toBe('GET')
  expect(download.suggestedFilename()).toBe('crackme.elf')
  // A server file wins a name clash with a text clue, and its download still goes to the server.
  await expect(files.getByRole('button', { name: 'notes.txt 내려받기' })).toHaveCount(1)
  await expect(files.getByRole('listitem').filter({ hasText: 'notes.txt' }).getByText('SHA-256')).toBeVisible()
  // A long line in an opened preview scrolls inside its box, not the phone page.
  await files.getByRole('listitem').filter({ hasText: 'strings.txt' }).getByText('미리 보기').click()
  const longPreview = files.getByLabel('strings.txt 내용')
  await expect(longPreview).toBeVisible()
  // The page clips sideways overflow, so measure the box itself: it must stay inside the phone width and scroll.
  const box = await longPreview.boundingBox()
  expect(box.x + box.width).toBeLessThanOrEqual(390)
  expect(await longPreview.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
  const a11y = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(a11y.violations.filter((item) => ['serious', 'critical'].includes(item.impact))).toEqual([])
})
