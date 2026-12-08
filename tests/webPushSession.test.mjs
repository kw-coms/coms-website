import './setupDom.mjs'
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'

import {
  rebindExistingSubscription,
  releasePushDeviceLocally,
  releasePushDeviceOnLogout,
  subscribeToPush,
} from '../src/services/webPush.ts'

const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/device-1'
let calls
let unsubscribed
let subscription

function install({ sessionValid = true } = {}) {
  calls = []
  unsubscribed = 0
  const store = new Map()
  subscription = {
    endpoint: ENDPOINT,
    toJSON() { return { endpoint: ENDPOINT, keys: { p256dh: 'BKey', auth: 'aKey' } } },
    async unsubscribe() { unsubscribed += 1; return true },
  }
  const registration = { pushManager: { getSubscription: async () => subscription, subscribe: async () => subscription } }
  Object.defineProperty(globalThis, 'navigator', {
    value: { serviceWorker: { ready: Promise.resolve(registration) }, userAgent: 'test' }, configurable: true,
  })
  window.PushManager = function PushManager() {}
  const FakeNotification = function Notification() {}
  FakeNotification.requestPermission = async () => 'granted'
  Object.defineProperty(FakeNotification, 'permission', { get: () => 'granted' })
  window.Notification = FakeNotification
  globalThis.Notification = FakeNotification
  Object.defineProperty(window, 'localStorage', {
    value: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) },
    configurable: true,
  })
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), method: init.method, body: init.body })
    if (String(url).endsWith('/public-key')) return Response.json({ publicKey: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8' })
    if (!sessionValid) return new Response('{}', { status: 401 })
    return new Response(null, { status: 204 })
  }
}

beforeEach(() => install())

test('logout asks the server to forget the device, then stops the browser subscription', async () => {
  await subscribeToPush(7)
  calls.length = 0

  await releasePushDeviceOnLogout()

  assert.deepEqual(calls.map((c) => [c.method, c.url.replace(/^.*\/api/, '/api')]), [['DELETE', '/api/web-push/subscriptions']])
  assert.deepEqual(JSON.parse(calls[0].body), { endpoint: ENDPOINT })
  assert.equal(unsubscribed, 1)
})

test('a failing server DELETE still lets logout continue and stops the browser subscription', async () => {
  install({ sessionValid: false })

  await releasePushDeviceOnLogout()

  assert.equal(unsubscribed, 1)
})

test('a session that is already gone only stops the browser side', async () => {
  await releasePushDeviceLocally()

  assert.deepEqual(calls, [])
  assert.equal(unsubscribed, 1)
})

test('only the member who enabled notifications gets the device re-registered automatically', async () => {
  await subscribeToPush(7)
  calls.length = 0

  await rebindExistingSubscription(8)
  assert.deepEqual(calls, [])

  await rebindExistingSubscription(7)
  assert.deepEqual(calls.map((c) => c.method), ['POST'])
})

test('after logout nobody is re-registered automatically, not even the same member', async () => {
  await subscribeToPush(7)
  await releasePushDeviceOnLogout()
  calls.length = 0
  subscription = { ...subscription }

  await rebindExistingSubscription(7)

  assert.deepEqual(calls, [])
})
