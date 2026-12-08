import './setupDom.mjs'
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'

import {
  rebindExistingSubscription,
  releasePushDeviceLocally,
  releasePushDeviceOnLogout,
  releasePushIfForeign,
  unsubscribeFromPush,
  subscribeToPush,
} from '../src/services/webPush.ts'
import { advanceSessionGeneration } from '../src/services/apiClient.ts'

const PUBLIC_KEY = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8'

function keyBytes(publicKey) {
  const padded = publicKey.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(publicKey.length / 4) * 4, '=')
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0))
}

const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/device-1'
let calls
let unsubscribed
let subscription
let subscribedWith
let store
let unsubscribeResult
let getSubscriptionGate

function makeSubscription(key = keyBytes(PUBLIC_KEY)) {
  return {
    endpoint: ENDPOINT,
    options: { applicationServerKey: key.buffer },
    toJSON() { return { endpoint: ENDPOINT, keys: { p256dh: 'BKey', auth: 'aKey' } } },
    async unsubscribe() { unsubscribed += 1; return unsubscribeResult },
  }
}

function install({ sessionValid = true } = {}) {
  calls = []
  unsubscribed = 0
  unsubscribeResult = true
  subscribedWith = []
  getSubscriptionGate = null
  store = new Map()
  subscription = makeSubscription()
  const registration = {
    pushManager: {
      getSubscription: async () => { if (getSubscriptionGate) await getSubscriptionGate; return subscription },
      subscribe: async (options) => { subscribedWith.push(options); subscription = makeSubscription(new Uint8Array(options.applicationServerKey)); return subscription },
    },
  }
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
    if (String(url).endsWith('/public-key')) return Response.json({ publicKey: PUBLIC_KEY })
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
  assert.equal(store.get('coms.push.owner'), undefined)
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
  assert.deepEqual(calls.filter((c) => c.method === 'POST').map((c) => JSON.parse(c.body).expectedMemberId), [7])
})

test('after logout nobody is re-registered automatically, not even the same member', async () => {
  await subscribeToPush(7)
  await releasePushDeviceOnLogout()
  calls.length = 0
  subscription = { ...subscription }

  await rebindExistingSubscription(7)

  assert.deepEqual(calls, [])
})

test('registration tells the server which member the browser thinks is signed in', async () => {
  await subscribeToPush(7)

  const post = calls.find((c) => c.method === 'POST')
  assert.equal(JSON.parse(post.body).expectedMemberId, 7)
})

test('an account switch while the browser is busy cancels the registration', async () => {
  let release
  getSubscriptionGate = new Promise((resolve) => { release = resolve })
  const pending = subscribeToPush(7)
  await new Promise((resolve) => setTimeout(resolve, 20))

  advanceSessionGeneration()
  release()
  const result = await pending

  assert.equal(result.status, 'unavailable')
  assert.equal(calls.some((c) => c.method === 'POST'), false)
  assert.equal(store.get('coms.push.owner'), undefined)
})

test('an automatic rebind that outlives a session change sends nothing', async () => {
  await subscribeToPush(7)
  calls.length = 0
  let release
  getSubscriptionGate = new Promise((resolve) => { release = resolve })
  const pending = rebindExistingSubscription(7)
  await new Promise((resolve) => setTimeout(resolve, 20))

  advanceSessionGeneration()
  release()
  await pending

  assert.equal(calls.some((c) => c.method === 'POST'), false)
})

test('a subscription made for an older server key is replaced, not reused', async () => {
  subscription = makeSubscription(new Uint8Array([4, 1, 2, 3]))
  const stale = subscription

  const result = await subscribeToPush(7)

  assert.equal(result.status, 'subscribed')
  assert.equal(subscribedWith.length, 1)
  assert.notEqual(subscription, stale)
  assert.equal(unsubscribed, 1)
})

test('a subscription for the current server key is kept as it is', async () => {
  await subscribeToPush(7)

  assert.equal(subscribedWith.length, 0)
  assert.equal(unsubscribed, 0)
})

test('another member signing in drops the device; the owner marker stays until the unsubscribe worked', async () => {
  await subscribeToPush(7)
  unsubscribeResult = false

  await releasePushIfForeign(8)
  assert.equal(unsubscribed, 1)
  assert.equal(store.get('coms.push.owner'), '7', 'a failed unsubscribe keeps the marker so the next load retries')

  unsubscribeResult = true
  await releasePushIfForeign(8)
  assert.equal(unsubscribed, 2)
  assert.equal(store.get('coms.push.owner'), undefined)
})

test('the member who enabled notifications keeps the device when they sign in again', async () => {
  await subscribeToPush(7)

  await releasePushIfForeign(7)

  assert.equal(unsubscribed, 0)
})

test('a browser subscription with no recorded owner is not handed to whoever signs in', async () => {
  await releasePushIfForeign(7)

  assert.equal(unsubscribed, 1)
})

test('a stalled server DELETE does not stop the browser from unsubscribing during logout', async () => {
  await subscribeToPush(7)
  globalThis.fetch = async (url, init) => {
    if (init?.method === 'DELETE') return new Promise(() => {})
    return new Response(null, { status: 204 })
  }

  await releasePushDeviceOnLogout(50)

  assert.equal(unsubscribed, 1)
  assert.equal(store.get('coms.push.owner'), undefined)
})

test('a failed browser unsubscribe during logout leaves the marker so the next load retries', async () => {
  await subscribeToPush(7)
  unsubscribeResult = false

  await releasePushDeviceOnLogout(50)

  assert.equal(store.get('coms.push.owner'), '7')
})

test('after the member turns notifications off, a browser that failed to let go is not re-registered', async () => {
  await subscribeToPush(7)
  unsubscribeResult = false

  await unsubscribeFromPush(7)
  calls.length = 0
  await rebindExistingSubscription(7)

  assert.equal(calls.some((c) => c.method === 'POST'), false)
  assert.equal(store.get('coms.push.owner'), '7', 'the failed browser unsubscribe is still retried')

  unsubscribeResult = true
  await releasePushIfForeign(7)
  assert.equal(store.get('coms.push.owner'), undefined)
})

test('turning notifications on again clears the off mark', async () => {
  await subscribeToPush(7)
  unsubscribeResult = false
  await unsubscribeFromPush(7)

  await subscribeToPush(7)
  calls.length = 0
  await rebindExistingSubscription(7)

  assert.equal(calls.filter((c) => c.method === 'POST').length, 1)
})

test('signing in again as the same member keeps the device and registers it under the new session', async () => {
  await subscribeToPush(7)
  calls.length = 0

  await releasePushIfForeign(7)
  await rebindExistingSubscription(7)

  assert.equal(unsubscribed, 0)
  assert.equal(calls.filter((c) => c.method === 'POST').length, 1)
})
