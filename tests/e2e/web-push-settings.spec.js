import { expect, test } from '@playwright/test'
import { mockAdminApis } from './visualSupport.js'

// Stands in for the browser's push stack: a fake service worker registration whose pushManager
// remembers one subscription, and a Notification whose permission the test chooses.
async function fakePushBrowser(page, { permission = 'default', supported = true, subscribed = false, ios = false } = {}) {
  await page.addInitScript(({ permission: initialPermission, supported: hasPush, subscribed: hasSubscription, ios: isIos }) => {
    if (isIos) Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)' })
    if (!hasPush) {
      delete window.PushManager
      return
    }
    const subscription = {
      endpoint: 'https://fcm.googleapis.com/fcm/send/device-1',
      toJSON() { return { endpoint: this.endpoint, keys: { p256dh: 'BKey', auth: 'aKey' } } },
      async unsubscribe() { window.__sub = null; return true },
    }
    window.__sub = hasSubscription ? subscription : null
    window.__permission = initialPermission
    const registration = {
      pushManager: {
        getSubscription: async () => window.__sub,
        subscribe: async () => { window.__sub = subscription; return subscription },
      },
    }
    Object.defineProperty(navigator, 'serviceWorker', { value: Object.assign(new EventTarget(), { ready: Promise.resolve(registration) }), configurable: true })
    window.PushManager = window.PushManager || function PushManager() {}
    const FakeNotification = function Notification() {}
    Object.defineProperty(FakeNotification, 'permission', { get: () => window.__permission })
    FakeNotification.requestPermission = async () => {
      window.__permission = initialPermission === 'denied' ? 'denied' : 'granted'
      return window.__permission
    }
    window.Notification = FakeNotification
  }, { permission, supported, subscribed, ios })
  await mockAdminApis(page)
  await page.route('**/api/notifications/preferences', (route) => route.fulfill({ status: 200, json: {
    commentOnPost: true, replyOnComment: true, noticeCreated: true, externalInvite: true,
    communityPostRestored: true, communityPostDeleted: true, recruitApplication: true,
  } }))
}

const toggle = (page) => page.getByRole('switch', { name: '이 기기에서 알림 받기' })

test('turning notifications on registers this device, turning them off removes it', async ({ page }) => {
  await fakePushBrowser(page)
  const posted = []
  const deleted = []
  await page.route('**/api/web-push/public-key', (route) => route.fulfill({ status: 200, json: { publicKey: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8' } }))
  await page.route('**/api/web-push/subscriptions', (route) => {
    const request = route.request()
    if (request.method() === 'POST') posted.push(request.postDataJSON())
    if (request.method() === 'DELETE') deleted.push(request.postDataJSON())
    return route.fulfill({ status: 204 })
  })

  await page.goto('/settings')
  await expect(toggle(page)).toHaveAttribute('aria-checked', 'false')

  await toggle(page).click()
  await expect(toggle(page)).toHaveAttribute('aria-checked', 'true')
  expect(posted).toEqual([{ endpoint: 'https://fcm.googleapis.com/fcm/send/device-1', keys: { p256dh: 'BKey', auth: 'aKey' }, expectedMemberId: 1 }])

  await toggle(page).click()
  await expect(toggle(page)).toHaveAttribute('aria-checked', 'false')
  expect(deleted).toEqual([{ endpoint: 'https://fcm.googleapis.com/fcm/send/device-1' }])
})

test('an already subscribed browser shows on and is re-bound to the member who enabled it', async ({ page }) => {
  await fakePushBrowser(page, { permission: 'granted', subscribed: true })
  await page.addInitScript(() => localStorage.setItem('coms.push.owner', '1'))
  await page.route('**/api/web-push/public-key', (route) => route.fulfill({ status: 200, json: { publicKey: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8' } }))
  const posted = []
  await page.route('**/api/web-push/subscriptions', (route) => {
    posted.push(route.request().postDataJSON())
    return route.fulfill({ status: 204 })
  })

  await page.goto('/settings')

  await expect(toggle(page)).toHaveAttribute('aria-checked', 'true')
  expect(posted.length).toBeGreaterThanOrEqual(1)
})

test('a different member signing in does not inherit the device and the browser drops it', async ({ page }) => {
  await fakePushBrowser(page, { permission: 'granted', subscribed: true })
  await page.addInitScript(() => localStorage.setItem('coms.push.owner', '99'))
  const posted = []
  await page.route('**/api/web-push/subscriptions', (route) => {
    posted.push(route.request().postDataJSON())
    return route.fulfill({ status: 204 })
  })

  await page.goto('/settings')

  await expect(toggle(page)).toBeVisible()
  await expect(toggle(page)).toHaveAttribute('aria-checked', 'false')
  await expect.poll(() => page.evaluate(() => window.__sub)).toBeNull()
  expect(posted).toHaveLength(0)
})

test('a blocked permission explains how to allow it and cannot be toggled', async ({ page }) => {
  await fakePushBrowser(page, { permission: 'denied' })

  await page.goto('/settings')

  await expect(page.getByText('브라우저에서 알림이 차단되어 있습니다.').first()).toBeVisible()
  await expect(toggle(page)).toBeDisabled()
})

test('a browser without push says so', async ({ page }) => {
  await fakePushBrowser(page, { supported: false })

  await page.goto('/settings')

  await expect(page.getByText('이 브라우저에서는 알림을 받을 수 없습니다.')).toBeVisible()
  await expect(toggle(page)).toBeDisabled()
})

test('iOS outside the home screen gets the add-to-home-screen hint', async ({ page }) => {
  await fakePushBrowser(page, { supported: false, ios: true })

  await page.goto('/settings')

  await expect(page.getByText('홈 화면에 추가한 뒤에 켤 수 있습니다.')).toBeVisible()
  await expect(toggle(page)).toBeDisabled()
})
