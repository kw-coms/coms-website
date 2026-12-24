import { expect, test } from '@playwright/test'
import { asMember, mockOptionalApis } from './visualSupport.js'

// The frontend of the live labs (docs/ctf-live-labs.md PR 7) against a mocked API. The challenge detail carries `labId`.
const ID = '0123456789abcdef'
const STUDENT_ID = '2023000002'
const challenge = { id: 'lab-sample', number: 7, title: '실습 환경 확인', category: 'WEB', difficulty: 'BEGINNER', points: 100, summary: '가상 서버를 직접 띄워 봅니다.', solvedCount: 0, tier: 3 }
const themes = ['standard', 'room403', 'folio', 'terminal', 'retro', 'blueprint']

// `current` answers GET /api/ctf/labs/instances/current (nothing running by default); it is routed after `labs`, so it wins.
async function mockCtf(page, labs, detail = { labId: 'sample' }, current = { status: 204 }) {
  await mockOptionalApis(page)
  await asMember(page)
  await page.addInitScript(() => sessionStorage.setItem('coms.intro.played:v1', '1'))
  await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: [challenge] }))
  await page.route('**/api/ctf/progress', (route) => route.fulfill({ json: { solvedIds: [] } }))
  await page.route('**/api/ctf/challenges/lab-sample', (route) => route.fulfill({ json: { challenge, briefing: '가상 서버에서 플래그를 찾으세요.', hint: '첫 화면을 보세요.', flagFormat: 'COMS{...}', artifacts: [], ...detail } }))
  await page.route('**/api/ctf/challenges/lab-sample/vote', (route) => route.fulfill({ json: { count: 0, median: null, ownVote: null, canVote: false } }))
  await page.route('**/api/ctf/labs/**', labs)
  await page.route('**/api/ctf/labs/instances/current', (route) => route.fulfill(current))
  // The lab itself is served by the lab container in production; here a stand-in page.
  await page.route('**/ctf-lab/i/**', (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><title>lab</title><h1>가상 실습 서버</h1>' }))
}

test('member starts a lab, gets its stable address, then stops it', async ({ page }) => {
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
  // A lab challenge ships no file: the lab is the material, so no empty attachments block.
  await expect(page.getByRole('heading', { name: '분석할 자료' })).toBeVisible()
  await expect(page.locator('.ctf-brief section').filter({ hasText: '분석할 자료' }).getByRole('region', { name: '실습 환경' })).toBeVisible()
  await expect(page.locator('.pj-attachments')).toHaveCount(0)
  await expect(page.getByRole('region', { name: '첨부 파일' })).toHaveCount(0)

  await panel.getByRole('button', { name: '실습 시작' }).click()
  await expect(panel.locator('.ctf-lab-chip')).toHaveText('실행 중')
  await expect(panel.locator('iframe')).toHaveCount(0)
  const stable = `${new URL(page.url()).origin}/study/ctf/7/lab`
  await expect(panel.getByLabel('실습 주소')).toHaveValue(stable)
  const open = panel.getByRole('link', { name: /새 탭에서 열기/ })
  await expect(open).toHaveAttribute('href', stable)
  await expect(open).toHaveAttribute('target', '_blank')
  await expect(open).toHaveAttribute('rel', 'noopener noreferrer')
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
  await expect(panel.getByLabel('실습 주소')).toHaveCount(0)
  await expect(panel.getByRole('button', { name: '다시 시작하기' })).toBeVisible()
  expect(calls).toEqual(['POST /api/ctf/labs/sample/instances', `DELETE /api/ctf/labs/sample/instances/${ID}`])
})

test('copy puts the stable address on the clipboard and says so', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await mockCtf(page, (route) => route.request().method() === 'POST'
    ? route.fulfill({ json: { id: ID, labId: 'sample', expiresAt: Date.now() + 60 * 60_000, path: `/ctf-lab/i/${ID}/` } })
    : route.fulfill({ status: 204 }))
  await page.goto('/study/ctf/7')
  const panel = page.getByRole('region', { name: '실습 환경' })
  await panel.getByRole('button', { name: '실습 시작' }).click()
  await panel.getByRole('button', { name: '주소 복사' }).click()
  await expect(panel.getByRole('status').filter({ hasText: '주소를 복사했어요' })).toBeVisible()
  // The confirmation goes away by itself.
  await expect(panel.getByRole('status').filter({ hasText: '주소를 복사했어요' })).toHaveCount(0, { timeout: 6000 })
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${new URL(page.url()).origin}/study/ctf/7/lab`)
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

test('a lab challenge while labs are off says when it will be available, never an empty heading', async ({ page }) => {
  await mockCtf(page, (route) => route.fulfill({ status: 404 }), {})
  await page.goto('/study/ctf/7')
  const section = page.locator('.ctf-brief section').filter({ has: page.getByRole('heading', { name: '분석할 자료' }) })
  await expect(section).toContainText('실습 환경이 준비되면 여기에서 시작할 수 있어요.')
  await expect(page.locator('.pj-attachments')).toHaveCount(0)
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

test.describe('stable lab address /study/ctf/7/lab', () => {
  const instance = () => ({ id: ID, labId: 'sample', expiresAt: Date.now() + 60 * 60_000, path: `/ctf-lab/i/${ID}/` })
  const remember = (page) => page.evaluate(([key, id]) => JSON.parse(localStorage.getItem(key) ?? 'null')?.id === id, [`coms-ctf-lab:v1:${STUDENT_ID}:sample`, ID])

  test('not running: shows the start page, starts, then lands on the lab address', async ({ page }) => {
    const calls = []
    await mockCtf(page, (route) => { calls.push(route.request().method()); return route.fulfill({ json: instance() }) })
    await page.goto('/study/ctf/7/lab')
    await expect(page.getByRole('heading', { level: 1, name: challenge.title })).toBeVisible()
    await expect(page.getByText('일부러 취약하게 만든 연습용 서버')).toBeVisible()
    await expect(page.getByRole('link', { name: '문제로 돌아가기' })).toHaveAttribute('href', '/study/ctf/7')
    expect(calls).toEqual([])
    await page.getByRole('button', { name: '실습 시작' }).click()
    await expect(page).toHaveURL(new RegExp(`/ctf-lab/i/${ID}/$`))
    await expect(page.getByRole('heading', { name: '가상 실습 서버' })).toBeVisible()
    expect(calls).toEqual(['POST'])
    expect(await remember(page)).toBe(true)
  })

  test('running (remembered, still alive): replaces the page with the lab without starting again', async ({ page }) => {
    const calls = []
    await mockCtf(page, (route) => { calls.push(`${route.request().method()} ${new URL(route.request().url()).pathname}`); return route.fulfill({ status: 204 }) })
    await page.addInitScript(([id, who]) => localStorage.setItem(`coms-ctf-lab:v1:${who}:sample`, JSON.stringify({ id, expiresAt: Date.now() + 30 * 60_000, activityAt: Date.now() })), [ID, STUDENT_ID])
    await page.goto('/study/ctf/7/lab')
    await expect(page).toHaveURL(new RegExp(`/ctf-lab/i/${ID}/$`))
    expect(calls).toContain('GET /api/ctf/labs/authz')
    expect(calls.some((call) => call.startsWith('POST'))).toBe(false)
  })

  test('started on another device: the server names it and the page opens it without starting again', async ({ page }) => {
    const calls = []
    await mockCtf(page, (route) => { calls.push(route.request().method()); return route.fulfill({ json: instance() }) }, { labId: 'sample' }, { json: instance() })
    await page.goto('/study/ctf/7/lab')
    await expect(page).toHaveURL(new RegExp(`/ctf-lab/i/${ID}/$`))
    expect(calls).not.toContain('POST')
    expect(await remember(page)).toBe(true)
  })

  test('another lab is running: says so with a link to it, and still warns that starting closes it', async ({ page }) => {
    await mockCtf(page, (route) => route.fulfill({ status: 204 }), { labId: 'sample' }, { json: { ...instance(), labId: 'web-csrf' } })
    // The link names the running lab's challenge, so the catalog must hold it (registered last, this route wins).
    await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: [challenge, { ...challenge, id: 'web-csrf', number: 99, title: 'CSRF 토큰' }] }))
    await page.goto('/study/ctf/7/lab')
    await expect(page.getByRole('link', { name: /CSRF 토큰 실습/ })).toHaveAttribute('href', '/study/ctf/web-csrf/lab')
    await expect(page.getByText('새로 시작하면 그 실습은 닫혀요').first()).toBeVisible()
    await expect(page.getByRole('button', { name: '실습 시작' })).toBeEnabled()
  })

  test('the running lab cannot be checked: the wait ends, the start page shows a note and 다시 확인', async ({ page }) => {
    await mockCtf(page, (route) => route.fulfill({ status: 204 }), { labId: 'sample' }, { status: 500, json: { message: 'down' } })
    await page.goto('/study/ctf/7/lab')
    await expect(page.getByText('실행 중인 실습이 있는지 확인하지 못했어요')).toBeVisible()
    await expect(page.getByRole('button', { name: '실습 시작' })).toBeEnabled()
    await expect(page.getByRole('button', { name: '다시 확인' })).toBeVisible()
    await expect(page.getByText('실습 환경을 확인하는 중…')).toHaveCount(0)
  })

  test('start refused: shows the existing message and stays, with the way back', async ({ page }) => {
    await mockCtf(page, (route) => route.fulfill({ status: 503, headers: { 'Retry-After': '90' }, json: { message: 'busy' } }))
    await page.goto('/study/ctf/7/lab')
    await page.getByRole('button', { name: '실습 시작' }).click()
    const alert = page.getByRole('alert').filter({ hasText: '실습 자리가 모두 찼어요' })
    await expect(alert).toBeVisible()
    await expect(alert.locator('svg')).toBeVisible()
    await expect(page).toHaveURL(/\/study\/ctf\/7\/lab$/)
    await expect(page.getByRole('link', { name: '문제로 돌아가기' })).toBeVisible()
  })

  test('start 429 shows the quota message', async ({ page }) => {
    await mockCtf(page, (route) => route.fulfill({ status: 429, headers: { 'Retry-After': '600' }, json: { message: 'q' } }))
    await page.goto('/study/ctf/7/lab')
    await page.getByRole('button', { name: '실습 시작' }).click()
    await expect(page.getByRole('alert').filter({ hasText: '시작 횟수를 모두 썼어요' })).toContainText('약 10분 뒤')
  })

  test('labs off (404 on start) and a challenge without a lab show the not-found state with a link back', async ({ page }) => {
    await mockCtf(page, (route) => route.fulfill({ status: 404, json: { message: 'Not Found' } }))
    await page.goto('/study/ctf/7/lab')
    await page.getByRole('button', { name: '실습 시작' }).click()
    await expect(page.getByRole('heading', { name: '실습 환경을 찾을 수 없어요' })).toBeVisible()
    await expect(page.getByRole('link', { name: '문제로 돌아가기' })).toHaveAttribute('href', '/study/ctf/7')
  })

  test('a challenge that is not a lab', async ({ page }) => {
    await mockCtf(page, (route) => route.fulfill({ status: 404 }), {})
    await page.goto('/study/ctf/7/lab')
    await expect(page.getByRole('heading', { name: '실습 환경을 찾을 수 없어요' })).toBeVisible()
    await expect(page.getByRole('link', { name: '문제로 돌아가기' })).toHaveAttribute('href', '/study/ctf/7')
  })

  test('login is required: the real login notice shows and no lab call is made', async ({ page }) => {
    const labCalls = []
    await mockOptionalApis(page)
    await page.addInitScript(() => sessionStorage.setItem('coms.intro.played:v1', '1'))
    await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: [challenge] }))
    await page.route('**/api/ctf/challenges/lab-sample', (route) => route.fulfill({ json: { challenge, briefing: 'b', hint: 'h', flagFormat: 'COMS{...}', artifacts: [], labId: 'sample' } }))
    await page.route('**/api/ctf/labs/**', (route) => { labCalls.push(route.request().url()); return route.fulfill({ status: 401 }) })
    await page.goto('/study/ctf/7/lab')
    await expect(page.locator('[data-members-gate]')).toBeVisible()
    await expect(page.getByRole('heading', { name: '동아리원 전용 공간이에요' })).toBeVisible()
    await expect(page.getByRole('button', { name: '실습 시작' })).toHaveCount(0)
    expect(labCalls).toEqual([])
  })

  test('the lab information failing to load is an alert with a retry, not a not-found page', async ({ page }) => {
    await mockCtf(page, (route) => route.fulfill({ status: 204 }))
    let fail = true
    await page.route('**/api/ctf/challenges/lab-sample', (route) => fail
      ? route.fulfill({ status: 500, json: { message: 'boom' } })
      : route.fulfill({ json: { challenge, briefing: 'b', hint: 'h', flagFormat: 'COMS{...}', artifacts: [], labId: 'sample' } }))
    await page.goto('/study/ctf/7/lab')
    await expect(page.getByRole('alert')).toContainText('불러오지 못했습니다')
    await expect(page.getByRole('heading', { name: '실습 환경을 찾을 수 없어요' })).toHaveCount(0)
    fail = false
    await page.getByRole('button', { name: '다시 시도' }).click()
    await expect(page.getByRole('button', { name: '실습 시작' })).toBeVisible()
  })

  test('two open panels of one lab do not keep waking each other', async ({ page, context }) => {
    const probes = { a: 0, b: 0 }
    const handler = (who) => (route) => {
      const request = route.request()
      if (request.method() === 'POST') return route.fulfill({ json: instance() })
      if (new URL(request.url()).pathname.endsWith('/authz')) probes[who]++
      return route.fulfill({ status: 204 })
    }
    await mockCtf(page, handler('a'))
    const second = await context.newPage()
    await mockCtf(second, handler('b'))
    await page.goto('/study/ctf/7')
    await second.goto('/study/ctf/7')
    const panelA = page.getByRole('region', { name: '실습 환경' })
    const panelB = second.getByRole('region', { name: '실습 환경' })
    await expect(panelB.locator('.ctf-lab-chip')).toHaveText('꺼져 있음')
    await panelA.getByRole('button', { name: '실습 시작' }).click()
    await expect(panelA.locator('.ctf-lab-chip')).toHaveText('실행 중')
    await expect(panelB.locator('.ctf-lab-chip')).toHaveText('실행 중')
    // A ping-pong would add a probe per hop; let it run long enough to show.
    await page.waitForTimeout(3000)
    expect(probes.a, 'the starting page never probes').toBeLessThanOrEqual(2)
    expect(probes.b, 'the following page probes once for the new instance').toBeLessThanOrEqual(2)
    expect(probes.b).toBeGreaterThanOrEqual(1)
  })

  test('another tab starting the lab updates the open problem page without a reload', async ({ page }) => {
    await mockCtf(page, (route) => route.fulfill({ status: 204 }))
    await page.goto('/study/ctf/7')
    const panel = page.getByRole('region', { name: '실습 환경' })
    await expect(panel.locator('.ctf-lab-chip')).toHaveText('꺼져 있음')
    // The launch tab writes the record; the browser then tells this tab through a storage event.
    // It is a plain file of this origin, not the app: a second app without the mocks would act on the record itself.
    const other = await page.context().newPage()
    await other.goto('/robots.txt')
    await other.evaluate(([key, id]) => localStorage.setItem(key, JSON.stringify({ id, expiresAt: Date.now() + 30 * 60_000, activityAt: Date.now() })), [`coms-ctf-lab:v1:${STUDENT_ID}:sample`, ID])
    await expect(panel.locator('.ctf-lab-chip')).toHaveText('실행 중')
    await other.evaluate((key) => localStorage.removeItem(key), `coms-ctf-lab:v1:${STUDENT_ID}:sample`)
    await expect(panel.locator('.ctf-lab-chip')).toHaveText('꺼져 있음')
  })
})
