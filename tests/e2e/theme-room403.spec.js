import { expect, test } from '@playwright/test'
import { mockOptionalApis } from './visualSupport.js'

const zoneRoutes = [
  ['게시판 벽', '/notices'],
  ['회로 실습대', '/lab/'],
  ['스터디 테이블', '/study'],
  ['프로젝트 작업대', '/projects'],
  ['행사 달력', '/activities'],
  ['출입문 · 모집', '/recruit'],
  ['문제 풀이석', '/study/algorithms'],
]

test.beforeEach(async ({ page }) => {
  await mockOptionalApis(page)
  await page.route('**/api/club-activities/**', (route) => route.fulfill({ status: 200, json: [] }))
  await page.addInitScript(() => window.sessionStorage.setItem('coms.intro.played:v1', '1'))
})

const useTheme = (page, theme, mode = 'dark') => page.addInitScript(([t, m]) => {
  localStorage.setItem('kwcoms-appearance-theme:v1', t)
  localStorage.setItem('kwcoms-theme-mode:v2', m)
}, [theme, mode])

test('403호 is picked from the appearance control and survives reload', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '화면 설정', exact: true }).scrollIntoViewIfNeeded()
  await page.getByRole('button', { name: '화면 설정', exact: true }).click()
  const group = page.getByRole('dialog', { name: '화면 설정' }).getByRole('radiogroup', { name: '사이트 테마' })
  await expect(group.getByRole('radio')).toHaveCount(5)
  await group.getByRole('radio', { name: '403호' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-appearance-theme', 'room403')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-appearance-theme', 'room403')
})

test('visitor home shows the drawing hero with working zone links', async ({ page }) => {
  await useTheme(page, 'room403')
  await page.goto('/')
  const labels = page.getByRole('navigation', { name: '403호 구역' })
  await expect(labels).toBeVisible()
  await expect(page.getByRole('img', { name: /복지관 403호 도면/ })).toBeVisible()
  for (const [name, href] of zoneRoutes) await expect(labels.getByRole('link', { name: new RegExp(name) })).toHaveAttribute('href', href)
  // Existing home content below the hero stays.
  await expect(page.getByRole('navigation', { name: '홈 한눈에 보기' })).toBeVisible()
  await labels.getByRole('link', { name: /스터디 테이블/ }).hover()
  await expect(page.locator('.r4-dw')).toHaveClass(/hz/)
  await expect(page.locator('.r4-dw .r4-z.on')).toHaveCount(1)
  await labels.getByRole('link', { name: /스터디 테이블/ }).click()
  await expect(page).toHaveURL(/\/study$/)
})

test('phone layout lists the zones under a cropped drawing', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await useTheme(page, 'room403')
  await page.goto('/')
  const list = page.getByRole('navigation', { name: '403호 구역 목록' })
  await expect(list.getByRole('link')).toHaveCount(7)
  await expect(page.getByRole('navigation', { name: '403호 구역', exact: true })).toBeHidden()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('other themes never request the hero chunk', async ({ page }) => {
  const chunks = []
  page.on('request', (request) => { if (/Room403Hero/.test(request.url())) chunks.push(request.url()) })
  for (const theme of ['standard', 'blueprint']) {
    await page.context().clearCookies()
    await useTheme(page, theme)
    await page.goto('/')
    await expect(page.locator('html')).toHaveAttribute('data-appearance-theme', theme)
    await expect(page.getByRole('navigation', { name: '홈 한눈에 보기' })).toBeVisible()
  }
  expect(chunks).toEqual([])
})

test('default theme keeps its home colors', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('data-appearance-theme', 'standard')
  const paint = await page.evaluate(() => {
    const root = getComputedStyle(document.documentElement)
    return { bg: root.getPropertyValue('--app-bg').trim(), accent: root.getPropertyValue('--app-accent').trim(), body: getComputedStyle(document.body).backgroundColor }
  })
  expect(paint.bg).toBe('#101114')
  expect(paint.accent).toBe('#0071e3')
  await expect(page.locator('.r4-dw')).toHaveCount(0)
})
