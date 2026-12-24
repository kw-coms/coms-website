import { expect, test } from '@playwright/test'
import { autoDriveModals, mockAdminApis } from './visualSupport.js'

test.use({ viewport: { width: 390, height: 844 } })

async function expectNoHorizontalScroll(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)
}

test('a member creates, rotates and stops a personal calendar address', async ({ page }) => {
  await mockAdminApis(page)
  await autoDriveModals(page)
  const calls = []
  let active = false
  let counter = 0
  await page.route('**/api/calendar/feed', (route) => {
    const method = route.request().method()
    calls.push(method)
    if (method === 'POST') {
      active = true
      counter += 1
      return route.fulfill({ json: { token: `token-${counter}` } })
    }
    if (method === 'DELETE') {
      active = false
      return route.fulfill({ status: 204 })
    }
    return route.fulfill({ json: { active } })
  })
  await page.goto('/monthly-calendar')
  const panel = page.getByTestId('calendar-subscribe')
  await panel.locator('summary').click()

  await expect(panel.getByRole('button', { name: '내 구독 주소 만들기' })).toBeVisible()
  await expect(panel.getByRole('textbox', { name: '공개 일정 주소' })).toHaveValue(/\/api\/calendar\/public\.ics\?school=1$/)
  await expect(panel.getByRole('textbox', { name: '내 일정 주소' })).toHaveCount(0)

  await panel.getByRole('button', { name: '내 구독 주소 만들기' }).click()
  const personal = panel.getByRole('textbox', { name: '내 일정 주소' })
  await expect(personal).toHaveValue(/\/api\/calendar\/feed\/token-1\.ics\?school=1$/)
  await expect(panel.getByRole('link', { name: '내 일정 캘린더 앱에서 열기' })).toHaveAttribute('href', /^webcal:\/\/.*\/api\/calendar\/feed\/token-1\.ics\?school=1$/)
  await expect(panel.getByRole('link', { name: '내 일정 구글 캘린더에 추가' })).toHaveAttribute('href', /^https:\/\/calendar\.google\.com\/calendar\/r\?cid=webcal/)

  await panel.getByRole('button', { name: '새 주소 만들기' }).click()
  await expect(personal).toHaveValue(/token-2\.ics\?school=1$/)

  await panel.getByRole('button', { name: '구독 끊기' }).click()
  await expect(personal).toHaveCount(0)
  await expect(panel.getByRole('button', { name: '내 구독 주소 만들기' })).toBeVisible()
  expect(calls).toEqual(['GET', 'POST', 'POST', 'DELETE'])
  await expectNoHorizontalScroll(page)
})
