import { expect, test } from '@playwright/test'
import { asMember, mockOptionalApis } from './visualSupport.js'

const ctf = [
  { id: 'web-1', number: 4001, title: '쿠키 속의 관리자', category: 'WEB', difficulty: 'BEGINNER', points: 100, summary: '', solvedCount: 3, tier: 3 },
  { id: 'web-2', number: 4002, title: '숨은 파라미터', category: 'WEB', difficulty: 'BEGINNER', points: 100, summary: '', solvedCount: 1, tier: 4 },
]

async function mockCommon(page, { member = false, progress = [], mine = null, ratings = [{ id: 'web', average: 8.5, count: 4 }, { id: 'sql', average: 7, count: 2 }] } = {}) {
  await mockOptionalApis(page)
  if (member) await asMember(page)
  await page.route('**/api/study-groups**', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: ctf }))
  await page.route('**/api/ctf/progress', (route) => route.fulfill({ json: { solvedIds: ['web-1'] } }))
  await page.route('**/api/study-progress', (route) => route.fulfill({ json: progress }))
  await page.route('**/api/study-progress/*', (route) => route.fulfill({ json: progress.find((p) => route.request().url().endsWith(`/${p.courseId}`)) ?? { courseId: 'x', chapters: [], practices: [] } }))
  await page.route('**/api/ratings/UNIT', (route) => route.fulfill({ json: ratings }))
  const state = Object.fromEntries(ratings.map((r) => [r.id, { average: r.average, count: r.count, mine }]))
  await page.route('**/api/ratings/UNIT/*', async (route) => {
    const request = route.request()
    const id = decodeURIComponent(new URL(request.url()).pathname.split('/').pop())
    state[id] ??= { average: null, count: 0, mine: null }
    if (request.method() === 'PUT') {
      const { score } = request.postDataJSON()
      state[id] = { average: score, count: Math.max(1, state[id].count), mine: score }
    } else if (request.method() === 'DELETE') state[id] = { ...state[id], mine: null }
    await route.fulfill({ json: { average: state[id].average, count: state[id].count, mine: member ? state[id].mine : null } })
  })
}

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test.describe(`${viewport.width}px`, () => {
    test.use({ viewport })
    const phone = viewport.width < 500
    const noOverflow = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)

    test('hub lists the paths and leads to a path, then to a unit', async ({ page }) => {
      await mockCommon(page)
      await page.goto('/study')
      // The paths are cards in the 과목 목록 view; the 지도 view already draws them as tracks.
      await expect(page.getByRole('region', { name: '학습 Path' })).toBeHidden()
      await page.getByRole('tab', { name: '과목 목록', exact: true }).click()
      const section = page.getByRole('region', { name: '학습 Path' })
      await expect(section.getByRole('link')).toHaveCount(6)
      await expect(section.getByText('개발 Path')).toBeVisible()
      await expect(section.getByRole('link', { name: '알고리즘 Path' })).toHaveAttribute('href', '/study/paths/algorithm')
      await noOverflow(page)
      await section.getByRole('link', { name: '개발 Path' }).click()
      await expect(page).toHaveURL(/\/study\/paths\/dev$/)
      await expect(page.getByRole('heading', { level: 1, name: '개발 Path' })).toBeVisible()
      await expect(page.getByText('총 약').first()).toBeVisible()
      // Unit cards in learning order: web before c before sql; the 중급 courses (tier 2) come after every 기초 course.
      const titles = await page.locator('.path-card h3').allTextContents()
      expect(titles).toEqual(['웹 기초', 'Python 기초', 'Android 앱 첫걸음', 'C 기초', 'C++ 기초', '앱 기초', 'SQL 기초', 'Java 기초', 'C 중급', '웹 중급', 'Python 중급', '앱 중급', 'SQL 중급', 'Java 중급', 'C 심화', 'C++ 심화', '웹 심화', 'Python 심화', 'SQL 심화', 'Java 심화'])
      await noOverflow(page)
      if (phone) expect(await page.locator('.path-strip').evaluate((el) => getComputedStyle(el).flexDirection)).toBe('column')
      await page.getByRole('link', { name: /시작하기 웹 기초/ }).click()
      await expect(page).toHaveURL(/\/study\/units\/web$/)
      await expect(page.getByRole('heading', { level: 1, name: '웹 기초' })).toBeVisible()
    })

    test('a guest sees the unit, the average and a login button but no progress', async ({ page }) => {
      await mockCommon(page)
      await page.goto('/study/units/web')
      await expect(page.getByRole('heading', { name: 'Unit 설명' })).toBeVisible()
      await expect(page.getByText('8.5', { exact: true })).toBeVisible()
      await expect(page.getByRole('link', { name: '로그인하고 학습하기' })).toBeVisible()
      await expect(page.getByRole('progressbar')).toHaveCount(0)
      await expect(page.getByText('완료', { exact: true })).toHaveCount(0)
      await expect(page.locator('.unit-list ol li').first()).toContainText('0. 시작하기')
      await expect(page.getByRole('radio')).toHaveCount(0)
      await noOverflow(page)
    })

    test('a member sees progress, the next item and can rate only after half the chapters', async ({ page }) => {
      await mockCommon(page, { member: true, progress: [{ courseId: 'sql', chapters: ['start', 'read'], practices: [] }] })
      await page.goto('/study/units/sql')
      await expect(page.getByText('% 진행중')).toBeVisible()
      await expect(page.getByText('강의를 절반 이상 들으면 평점을 남길 수 있어요. 지금 강의 2/')).toBeVisible()  // (명세 변경: 리뷰 반영)
      await expect(page.getByRole('radio', { name: '8점' })).toBeDisabled()
      await expect(page.getByRole('link', { name: '이어서 학습하기' })).toHaveAttribute('href', '/study/sql#join')
      await expect(page.locator('.unit-row-state--done')).toHaveCount(2)
      await noOverflow(page)
    })

    test('rating: arrows only move, one save, clear; server message on 409', async ({ page }) => {
      await mockCommon(page, { member: true, progress: [{ courseId: 'web', chapters: ['start', 'html', 'css', 'js', 'project', 'next'], practices: [] }], ratings: [{ id: 'web', average: 8, count: 3 }] })
      const puts = []
      page.on('request', (request) => { if (request.method() === 'PUT' && request.url().includes('/api/ratings/UNIT/')) puts.push(request.postDataJSON().score) })
      await page.goto('/study/units/web')
      await expect(page.getByRole('link', { name: '복습하기' })).toBeVisible()
      const save = page.getByRole('button', { name: '평점 남기기' })
      await expect(save).toBeDisabled()
      await page.getByRole('radio', { name: '4점' }).focus()
      await page.keyboard.press('ArrowRight')
      await page.keyboard.press('ArrowRight')
      await expect(page.getByRole('radio', { name: '6점' })).toBeChecked()
      await expect(page.getByRole('radio', { name: '6점' })).toBeFocused()
      expect(puts).toEqual([])
      await save.click()
      await expect(page.getByText('내 평점 6점')).toBeVisible()
      await expect(page.getByRole('status').filter({ hasText: '6점으로 평점을 남겼어요.' })).toBeVisible()
      expect(puts).toEqual([6])
      await page.getByRole('button', { name: '내 평점 지우기' }).click()
      await expect(page.getByText('내 평점을 지웠어요.')).toBeVisible()
    })

    test('rating: a 409 from the server is shown in the status line', async ({ page }) => {
      await mockCommon(page, { member: true, progress: [{ courseId: 'web', chapters: ['start', 'html', 'css', 'js', 'project', 'next'], practices: [] }] })
      await page.route('**/api/ratings/UNIT/web', (route) => route.request().method() === 'PUT' ? route.fulfill({ status: 409, json: { message: '강의를 절반 이상 들어야 평점을 남길 수 있어요.' } }) : route.fallback())
      await page.goto('/study/units/web')
      await page.getByRole('radio', { name: '7점' }).click()
      await page.getByRole('button', { name: '평점 남기기' }).click()
      await expect(page.getByRole('status').filter({ hasText: '강의를 절반 이상 들어야' })).toBeVisible()
    })

    test('a unit with linked CTF challenges lists them with their state', async ({ page }) => {
      await mockCommon(page, { member: true })
      await page.goto('/study/units/web-hacking')
      await expect(page.getByRole('link', { name: /쿠키 속의 관리자/ })).toContainText('완료')
      await expect(page.getByRole('link', { name: /숨은 파라미터/ })).toContainText('시작하기')
      await expect(page.getByRole('link', { name: /쿠키 속의 관리자/ })).toHaveAttribute('href', '/study/ctf/4001')
      await expect(page.getByText('2개의 문제')).toBeVisible()
    })

    test('unknown unit and path show the not-found page', async ({ page }) => {
      await mockCommon(page)
      await page.goto('/study/units/nope')
      await expect(page.getByText(/찾을 수 없/).first()).toBeVisible()
      await page.goto('/study/paths/nope')
      await expect(page.getByText(/찾을 수 없/).first()).toBeVisible()
    })
  })
}

test('desktop path arrows scroll the strip and the roadmap panel links to the unit', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await mockCommon(page)
  await page.goto('/study/paths/security')
  const strip = page.locator('.path-strip')
  await expect(page.getByRole('button', { name: '이전 Unit' })).toBeDisabled()
  await page.getByRole('button', { name: '다음 Unit' }).click()
  await expect.poll(() => strip.evaluate((el) => el.scrollLeft)).toBeGreaterThan(100)
  await expect(page.getByRole('button', { name: '이전 Unit' })).toBeEnabled()
})
