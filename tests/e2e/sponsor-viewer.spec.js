import { expect, test } from '@playwright/test'
import { mockAdminApis, mockOptionalApis, signInHint, trackRequests } from './visualSupport.js'

// 후원자 목록은 보는 사람에 따라 다르다(비회원: 익명 자리 표시자, 회원: 실명). 서버 응답을 흉내 내
// /api/auth/me의 응답이 완료되기 전에는 게스트 목록을 반환한다.

const skipIntro = (page) => page.addInitScript(() => window.sessionStorage.setItem('coms.intro.played:v1', '1'))
const ME = { id: 5, studentId: '2023000002', name: '홍길동', role: 'USER', emailVerified: true }
const sponsor = (over) => ({ id: null, name: '익명 후원자', tierId: 1, logoUrl: null, linkUrl: null, description: null, sinceDate: null, untilDate: null, anonymous: true, ...over })
const tier = (sponsors) => [{ id: 1, name: 'Gold', color: '#caa54a', description: null, sortOrder: 0, sponsors }]

async function mockSponsors(page, loggedIn) {
  await page.route('**/api/sponsors/page', (route) => route.fulfill({
    json: { settings: {}, bannerImageUrl: null, sponsorCount: 1, tierCount: 1 },
  }))
  await page.route('**/api/sponsors', (route) => route.fulfill({
    headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' },
    json: loggedIn() ? tier([sponsor({ id: 7, name: '실명후원사', anonymous: false })]) : tier([sponsor({})]),
  }))
}

test('guest sees the anonymous placeholder', async ({ page }) => {
  await skipIntro(page)
  await mockOptionalApis(page)
  await mockSponsors(page, () => false)
  await page.goto('/sponsors')
  await expect(page.getByText('익명 후원자').first()).toBeVisible()
  await expect(page.getByText('실명후원사')).toHaveCount(0)
})

test('sponsors are one list: no tier names, colours or tier count, even from an older server', async ({ page }) => {
  await skipIntro(page)
  await mockOptionalApis(page)
  await page.route('**/api/sponsors/page', (route) => route.fulfill({
    json: { settings: { showTierLabels: true }, bannerImageUrl: null, sponsorCount: 2, tierCount: 2 },
  }))
  await page.route('**/api/sponsors', (route) => route.fulfill({
    json: [
      { id: 1, name: 'Gold', color: '#caa54a', description: '골드 설명', sortOrder: 0, sponsors: [sponsor({ id: 7, name: '첫째 후원사', anonymous: false })] },
      { id: 2, name: 'Silver', color: '#999999', description: null, sortOrder: 1, sponsors: [sponsor({ id: 8, name: '둘째 후원사', tierId: 2, anonymous: false })] },
    ],
  }))
  await page.goto('/sponsors')
  await expect(page.getByRole('list', { name: '후원자 목록' }).getByRole('listitem')).toHaveCount(2)
  await expect(page.getByText(/^모두 \d+명$/)).toBeVisible()
  await expect(page.getByRole('main')).not.toContainText(/Gold|Silver|골드 설명|후원 등급/)
})

test('the list waits for /api/auth/me, so a member never gets (or caches) the guest list', async ({ page }) => {
  await skipIntro(page)
  await mockOptionalApis(page)
  await signInHint(page)
  let loggedIn = false
  let release
  const held = new Promise((resolve) => { release = resolve })
  await page.route('**/api/auth/me', async (route) => {
    await held
    loggedIn = true
    await route.fulfill({ json: ME })
  })
  await mockSponsors(page, () => loggedIn)
  const listRequests = trackRequests(page, /\/api\/sponsors$/)
  await page.goto('/sponsors')
  await page.waitForTimeout(500)
  expect(listRequests.length).toBe(0)
  release()
  await expect(page.getByText('실명후원사')).toBeVisible()
  await expect(page.getByText('익명 후원자')).toHaveCount(0)
  expect(listRequests.length).toBe(1)
})

test.describe('editor chunk held back', () => {
  // A service worker would answer the chunk itself and page.route would never see it.
  test.use({ serviceWorkers: 'block' })

  test('the page settings are not saved with an empty introduction while its editor is still loading', async ({ page }) => {
    await skipIntro(page)
    await mockAdminApis(page)
    const settings = { introHtml: '<p>지켜야 할 소개글</p>' }
    const saves = []
    await page.route('**/api/admin/sponsors', (route) => route.fulfill({ json: [] }))
    await page.route('**/api/admin/sponsors/page', (route) => {
      if (route.request().method() === 'PUT') saves.push(route.request().postDataJSON())
      return route.fulfill({ json: settings })
    })
    let release
    const held = new Promise((resolve) => { release = resolve })
    await page.route('**/assets/TiptapTextEditor-*.js', async (route) => { await held; await route.continue() })
    try {
      await page.goto('/admin?tab=sponsors')
      const save = page.getByRole('button', { name: '설정 저장' })
      await save.click()
      await expect(page.getByText('편집기를 불러오는 중입니다. 잠시 후 저장해주세요.')).toBeVisible()
      expect(saves).toEqual([])
      release()
      await expect(page.locator('[contenteditable="true"]').first()).toContainText('지켜야 할 소개글')
      await save.click()
      await expect.poll(() => saves.length).toBe(1)
      expect(saves[0].introHtml).toContain('지켜야 할 소개글')
    } finally {
      release()
    }
  })
})
