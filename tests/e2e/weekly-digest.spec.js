import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { mockAdminApis } from './visualSupport.js'

const digest = {
  weekStart: '2026-12-07',
  weekEnd: '2026-12-13',
  sections: [
    { key: 'schedule', title: '이번 주 일정', items: [{ title: '정기 회의', when: '12월 9일 (수) 18:00', path: '/monthly-calendar' }] },
    { key: 'notices', title: '지난 7일의 새 공지', items: [{ title: '총회 안내', when: '12월 8일 (화)', path: '/notices/5' }] },
    { key: 'study', title: '내 스터디 이번 주 회차', items: [] },
    { key: 'recruiting', title: '모집 중인 스터디', items: [{ title: '알고리즘 스터디', when: null, path: '/study/groups/3' }] },
  ],
}
const emptyDigest = { ...digest, sections: digest.sections.map((section) => ({ ...section, items: [] })) }

async function noHorizontalScroll(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
}

async function noSeriousViolations(page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(results.violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => v.id)).toEqual([])
}

test.describe('weekly digest at 390px', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('a member sees this week, with links and no horizontal scroll', async ({ page }) => {
    await mockAdminApis(page)
    await page.route('**/api/weekly', (route) => route.fulfill({ json: digest }))
    await page.goto('/weekly')
    await expect(page.getByRole('heading', { level: 1, name: '이번 주 소식' })).toBeVisible()
    await expect(page.getByTestId('weekly-range')).toContainText('12월 7일 ~ 12월 13일')
    await expect(page.getByRole('link', { name: '정기 회의' })).toHaveAttribute('href', '/monthly-calendar')
    await expect(page.getByRole('link', { name: '총회 안내' })).toHaveAttribute('href', '/notices/5')
    await expect(page.getByRole('region', { name: '내 스터디 이번 주 회차' }).getByText('이번 주는 없음')).toBeVisible()
    await noHorizontalScroll(page)
    await noSeriousViolations(page)
  })

  test('an empty week says so in every block', async ({ page }) => {
    await mockAdminApis(page)
    await page.route('**/api/weekly', (route) => route.fulfill({ json: emptyDigest }))
    await page.goto('/weekly')
    await expect(page.getByText('이번 주는 없음')).toHaveCount(4)
    await noHorizontalScroll(page)
    await noSeriousViolations(page)
  })

  test('the weekly mail switch in notification settings saves', async ({ page }) => {
    await mockAdminApis(page)
    let prefs = { commentOnPost: true, replyOnComment: true, noticeCreated: true, externalInvite: true, communityPostRestored: true, communityPostDeleted: true, recruitApplication: true, emailWeeklyDigest: false }
    const saved = []
    await page.route('**/api/notifications/preferences', (route) => {
      if (route.request().method() === 'PUT') {
        prefs = route.request().postDataJSON()
        saved.push(prefs)
      }
      return route.fulfill({ json: prefs })
    })
    await page.goto('/settings#settings-notifications')
    const toggle = page.getByRole('switch', { name: /주간 소식 메일/ })
    await expect(toggle).toHaveAttribute('aria-checked', 'false')
    await toggle.click()
    await page.getByRole('button', { name: '알림 설정 저장' }).click()
    await expect.poll(() => saved.length).toBe(1)
    expect(saved[0].emailWeeklyDigest).toBe(true)
    await expect(toggle).toHaveAttribute('aria-checked', 'true')
    await noHorizontalScroll(page)
  })
})

test('the member home card links to /weekly', async ({ page }) => {
  await mockAdminApis(page)
  await page.route('**/api/weekly', (route) => route.fulfill({ json: digest }))
  await page.goto('/')
  const card = page.getByTestId('weekly-home-card').first()
  await expect(card).toContainText('일정 1건')
  await card.click()
  await expect(page).toHaveURL(/\/weekly$/)
})
