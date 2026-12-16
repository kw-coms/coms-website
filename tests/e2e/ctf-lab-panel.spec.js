import { expect, test } from '@playwright/test'
import { asMember, mockOptionalApis } from './visualSupport.js'

// The frontend of the live labs (docs/ctf-live-labs.md PR 7) against a mocked API. The challenge detail carries `labId`.
const ID = '0123456789abcdef'
const challenge = { id: 'lab-sample', number: 7, title: '실습 환경 확인', category: 'WEB', difficulty: 'BEGINNER', points: 100, summary: '가상 서버를 직접 띄워 봅니다.', solvedCount: 0, tier: 3 }
const themes = ['standard', 'room403', 'folio', 'terminal', 'retro', 'blueprint']

async function mockCtf(page, labs, detail = { labId: 'sample' }) {
  await mockOptionalApis(page)
  await asMember(page)
  await page.addInitScript(() => sessionStorage.setItem('coms.intro.played:v1', '1'))
  await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: [challenge] }))
  await page.route('**/api/ctf/progress', (route) => route.fulfill({ json: { solvedIds: [] } }))
  await page.route('**/api/ctf/challenges/lab-sample', (route) => route.fulfill({ json: { challenge, briefing: '가상 서버에서 플래그를 찾으세요.', hint: '첫 화면을 보세요.', flagFormat: 'COMS{...}', artifacts: [], ...detail } }))
  await page.route('**/api/ctf/challenges/lab-sample/vote', (route) => route.fulfill({ json: { count: 0, median: null, ownVote: null, canVote: false } }))
  await page.route('**/api/ctf/labs/**', labs)
  // The lab itself is served by the lab container in production; here a stand-in page.
  await page.route('**/ctf-lab/i/**', (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><title>lab</title><h1>가상 실습 서버</h1>' }))
}

test('member starts a lab, works in the sandboxed frame, then stops it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const calls = []
  await mockCtf(page, (route) => {
    const request = route.request()
    calls.push(`${request.method()} ${new URL(request.url()).pathname}`)
    if (request.method() === 'POST') return route.fulfill({ json: { id: ID, labId: 'sample', expiresAt: Date.now() + 60 * 60_000, path: `/ctf-lab/i/${ID}/` } })
    return route.fulfill({ status: 204 })
  })
  await page.goto('/study/ctf/7')
  const panel = page.getByRole('region', { name: '실습 환경' })
  await expect(panel).toBeVisible()
  await expect(panel.locator('.ctf-lab-chip')).toHaveText('꺼져 있음')
  await expect(panel.locator('iframe')).toHaveCount(0)

  await panel.getByRole('button', { name: '실습 시작' }).click()
  await expect(panel.locator('.ctf-lab-chip')).toHaveText('실행 중')
  const frame = panel.locator('iframe')
  await expect(frame).toHaveAttribute('src', `/ctf-lab/i/${ID}/`)
  await expect(frame).toHaveAttribute('sandbox', 'allow-scripts allow-forms')
  await expect(frame).toHaveAttribute('referrerpolicy', 'no-referrer')
  await expect(page.frameLocator('iframe[title="실습 환경"]').getByRole('heading', { name: '가상 실습 서버' })).toBeVisible()
  await expect(panel.getByRole('link', { name: /새 탭에서 열기/ })).toHaveAttribute('href', `/ctf-lab/i/${ID}/`)
  const timers = panel.getByRole('timer')
  await expect(timers).toHaveCount(2)
  await expect(timers.first()).toHaveText(/^(59:5\d|60:00)$/)
  await expect(timers.last()).toHaveText(/^(14:5\d|15:00)$/)
  // The flag form stays the existing one, below the panel.
  await expect(page.getByRole('heading', { name: '플래그 제출' })).toBeVisible()
  for (const name of ['새 탭에서 열기', '다시 시작', '중지']) {
    const box = await panel.getByRole(name === '새 탭에서 열기' ? 'link' : 'button', { name: new RegExp(name) }).boundingBox()
    expect(box.height, `${name} is a 44px target`).toBeGreaterThanOrEqual(43.5)
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)

  await panel.getByRole('button', { name: '중지' }).click()
  await expect(panel.locator('.ctf-lab-chip')).toHaveText('끝남')
  await expect(panel.locator('iframe')).toHaveCount(0)
  await expect(panel.getByRole('button', { name: '다시 시작하기' })).toBeVisible()
  expect(calls).toEqual(['POST /api/ctf/labs/sample/instances', `DELETE /api/ctf/labs/sample/instances/${ID}`])
})

test('labs switched off mid-session: the panel gives way to a quiet note', async ({ page }) => {
  await mockCtf(page, (route) => route.fulfill({ status: 404, json: { message: 'Not Found' } }))
  await page.goto('/study/ctf/7')
  await page.getByRole('button', { name: '실습 시작' }).click()
  await expect(page.getByRole('region', { name: '실습 환경' })).toHaveCount(0)
  await expect(page.getByRole('note').filter({ hasText: '실습 준비 중' })).toBeVisible()
  await expect(page.locator('iframe')).toHaveCount(0)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: '플래그 제출' })).toBeVisible()
})

test('a challenge without labId (labs off or no lab) shows no panel and no note', async ({ page }) => {
  const calls = []
  await mockCtf(page, (route) => { calls.push(route.request().url()); return route.fulfill({ status: 404 }) }, {})
  await page.goto('/study/ctf/7')
  await expect(page.getByRole('heading', { name: '플래그 제출' })).toBeVisible()
  await expect(page.getByRole('region', { name: '실습 환경' })).toHaveCount(0)
  await expect(page.getByText('실습 준비 중')).toHaveCount(0)
  expect(calls).toEqual([])
})

test('a full quota shows the wait and keeps the page usable in every theme', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await mockCtf(page, (route) => route.fulfill({ status: 429, headers: { 'Retry-After': '600' }, json: { message: '실습은 한 시간에 6번까지 시작할 수 있어요. 잠시 뒤에 다시 시도해 주세요.' } }))
  await page.addInitScript(() => {
    const theme = new URL(location.href).searchParams.get('theme-under-test')
    if (theme) localStorage.setItem('kwcoms-appearance-theme:v1', theme)
  })
  for (const theme of themes) {
    await page.goto(`/study/ctf/7?theme-under-test=${theme}`)
    await expect(page.locator('html')).toHaveAttribute('data-appearance-theme', theme)
    await page.getByRole('button', { name: '실습 시작' }).click()
    const alert = page.getByRole('alert').filter({ hasText: '시작 횟수를 모두 썼어요' })
    await expect(alert).toContainText('약 10분 뒤에 다시 시도할 수 있어요')
    await expect(alert.locator('svg')).toBeVisible()
    await expect(page.getByRole('button', { name: '실습 시작' })).toBeDisabled()
    const box = await page.getByRole('button', { name: '실습 시작' }).boundingBox()
    expect(box.height, `${theme} start button is a 44px target`).toBeGreaterThanOrEqual(43.5)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${theme} has no sideways scroll`).toBe(0)
  }
})
