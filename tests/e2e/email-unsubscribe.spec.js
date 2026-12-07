import { expect, test } from '@playwright/test'
import { mockOptionalApis } from './visualSupport.js'

test.use({ serviceWorkers: 'block' })

const UNSUBSCRIBE = '**/api/notifications/email/unsubscribe?token=*'

test('unsubscribe link shows what it turns off and only acts on the button', async ({ page }) => {
  await mockOptionalApis(page)
  const methods = []
  await page.route(UNSUBSCRIBE, (route) => {
    methods.push(route.request().method())
    return route.fulfill({ json: { categories: ['새 공지'], all: false } })
  })

  await page.goto('/notifications/unsubscribe?token=abc.def')
  await expect(page.getByRole('heading', { name: '이메일 알림 끄기' })).toBeVisible()
  await expect(page.getByText('새 공지 메일을 더 받지 않으시겠어요?')).toBeVisible()
  expect(methods).toEqual(['GET'])

  await page.getByRole('button', { name: '메일 끄기' }).click()
  await expect(page.getByText('새 공지 메일을 껐습니다.')).toBeVisible()
  expect(methods).toEqual(['GET', 'POST'])
  await expect(page.getByRole('link', { name: '알림 설정 바꾸기' })).toHaveAttribute('href', '/settings')
})

test('expired or tampered link shows the server message', async ({ page }) => {
  await mockOptionalApis(page)
  await page.route(UNSUBSCRIBE, (route) => route.fulfill({
    status: 410,
    json: { message: '수신 거부 링크가 만료되었습니다. 설정에서 알림 메일을 꺼 주세요.' },
  }))

  await page.goto('/notifications/unsubscribe?token=old')
  await expect(page.getByRole('alert')).toHaveText('수신 거부 링크가 만료되었습니다. 설정에서 알림 메일을 꺼 주세요.')
  await expect(page.getByRole('button', { name: '메일 끄기' })).toHaveCount(0)
})
