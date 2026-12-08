import { request, requestNoContent, sessionGeneration } from './apiClient'

// Standard Web Push (RFC 8030/8291/8292): the browser's own push service delivers messages that
// our server signs with its VAPID key, so no Firebase or other third-party account is involved.
// The service worker side lives in public/push-listener.js.

export type PushUiState = 'unsupported' | 'ios-install' | 'denied' | 'on' | 'off'

export interface PushEnvironment {
  supported: boolean
  ios: boolean
  standalone: boolean
  permission: NotificationPermission | 'unsupported'
  subscribed: boolean
  // This browser's subscription was enabled by the member who is looking at the settings now.
  ownerMatches: boolean
}

// What the settings control should show. iOS Safari only exposes push to a site that was added to
// the home screen, so there an unsupported browser gets an install hint instead of a dead end.
export function resolvePushState(env: PushEnvironment): PushUiState {
  if (!env.supported) return env.ios && !env.standalone ? 'ios-install' : 'unsupported'
  if (env.permission === 'denied') return 'denied'
  return env.subscribed && env.ownerMatches && env.permission === 'granted' ? 'on' : 'off'
}

export function isPushSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  )
}

function isIos(): boolean {
  if (typeof navigator === 'undefined') return false
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

function isStandalone(): boolean {
  if (typeof window === 'undefined') return false
  const nav = navigator as Navigator & { standalone?: boolean }
  return nav.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches === true
}

async function currentSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null
  try {
    // `ready` never settles when no service worker is registered (dev builds), so do not wait forever.
    const registration = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
    ])
    return registration ? await registration.pushManager.getSubscription() : null
  } catch {
    return null
  }
}

export async function readPushEnvironment(memberId?: number | string | null): Promise<PushEnvironment> {
  const supported = isPushSupported()
  return {
    supported,
    ios: isIos(),
    standalone: isStandalone(),
    permission: supported ? Notification.permission : 'unsupported',
    subscribed: supported ? (await currentSubscription()) !== null : false,
    ownerMatches: memberId != null && isOwner(memberId),
  }
}

// expectedMemberId tells the server who this browser believes is signed in: another tab may have
// switched accounts meanwhile, and the server refuses (409) rather than bind the device to them.
function toServerBody(subscription: PushSubscription, memberId: number | string) {
  const json = subscription.toJSON()
  return {
    endpoint: json.endpoint,
    keys: { p256dh: json.keys?.p256dh, auth: json.keys?.auth },
    expectedMemberId: Number(memberId),
  }
}

function applicationServerKey(publicKey: string): Uint8Array {
  const padded = publicKey.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(publicKey.length / 4) * 4, '=')
  const raw = atob(padded)
  return Uint8Array.from(raw, (char) => char.charCodeAt(0))
}

function sameKey(existing: ArrayBuffer | null | undefined, expected: Uint8Array): boolean {
  // Some browsers do not expose the key; nothing to compare then, so keep the subscription.
  if (!existing) return true
  const bytes = new Uint8Array(existing)
  return bytes.length === expected.length && bytes.every((value, index) => value === expected[index])
}

// The subscription this browser holds is bound to one VAPID public key. After a key rotation the
// old one can never be sent to successfully, so it is replaced rather than re-registered.
async function ensureSubscription(
  registration: ServiceWorkerRegistration,
  publicKey: string,
): Promise<{ subscription: PushSubscription; created: boolean }> {
  const key = applicationServerKey(publicKey)
  let existing = await registration.pushManager.getSubscription()
  if (existing && !sameKey(existing.options?.applicationServerKey, key)) {
    await existing.unsubscribe()
    existing = null
  }
  if (existing) return { subscription: existing, created: false }
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: key as BufferSource,
  })
  return { subscription, created: true }
}

// Which member turned notifications on for this browser. A different member signing in later must
// not inherit the device silently, so automatic re-registration only happens for the same one.
const OWNER_KEY = 'coms.push.owner'

function rememberOwner(memberId: number | string) {
  try { window.localStorage.setItem(OWNER_KEY, String(memberId)) } catch { /* private mode */ }
}

function forgetOwner() {
  try { window.localStorage.removeItem(OWNER_KEY) } catch { /* private mode */ }
}

function isOwner(memberId: number | string): boolean {
  try { return window.localStorage.getItem(OWNER_KEY) === String(memberId) } catch { return false }
}

// The member switched notifications off here on purpose. While this is set nothing re-registers the
// device automatically, even if the browser failed to let go of the subscription; only turning
// notifications on again clears it.
const OFF_KEY = 'coms.push.off'

function markOff(memberId: number | string) {
  try { window.localStorage.setItem(OFF_KEY, String(memberId)) } catch { /* private mode */ }
}

function clearOff() {
  try { window.localStorage.removeItem(OFF_KEY) } catch { /* private mode */ }
}

function isOff(memberId: number | string): boolean {
  try { return window.localStorage.getItem(OFF_KEY) === String(memberId) } catch { return false }
}

export type PushSubscribeResult =
  | { status: 'subscribed' }
  | { status: 'denied' }
  | { status: 'unavailable' }
  | { status: 'error'; message: string }

// Must be invoked from an explicit user gesture: Notification.requestPermission only shows a real
// prompt inside one. Never call this on load.
export async function subscribeToPush(memberId: number | string): Promise<PushSubscribeResult> {
  if (!isPushSupported()) return { status: 'unavailable' }
  const startedSession = sessionGeneration().session
  let permission: NotificationPermission
  try {
    permission = await Notification.requestPermission()
  } catch {
    return { status: 'unavailable' }
  }
  if (permission !== 'granted') return { status: 'denied' }

  let created: PushSubscription | null = null
  try {
    const { publicKey } = (await request('/api/web-push/public-key')) as { publicKey: string }
    const registration = await navigator.serviceWorker.ready
    const ensured = await ensureSubscription(registration, publicKey)
    if (ensured.created) created = ensured.subscription
    // The account may have changed while the browser was busy: never register for the new one.
    if (sessionGeneration().session !== startedSession) {
      await created?.unsubscribe().catch(() => false)
      return { status: 'unavailable' }
    }
    await requestNoContent('/api/web-push/subscriptions', {
      method: 'POST',
      body: JSON.stringify(toServerBody(ensured.subscription, memberId)),
    })
    rememberOwner(memberId)
    clearOff()
    return { status: 'subscribed' }
  } catch (err) {
    // Keep the browser and the server in agreement: no half-registered device.
    await created?.unsubscribe().catch(() => false)
    const message = err instanceof Error && err.message ? err.message : '알림을 켜지 못했습니다. 잠시 뒤 다시 시도해 주세요.'
    return { status: 'error', message }
  }
}

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T | undefined> {
  return Promise.race([work, new Promise<undefined>((resolve) => setTimeout(resolve, ms))])
}

async function deleteOnServer(endpoint: string): Promise<void> {
  try {
    await requestNoContent('/api/web-push/subscriptions', { method: 'DELETE', body: JSON.stringify({ endpoint }) })
  } catch {
    // The server also ends the subscription with the login session; a dead endpoint is pruned on its next send.
  }
}

// The owner marker is cleared only once the browser really let go of the subscription. If the
// unsubscribe fails the marker stays, and the next page load retries (see releasePushIfForeign).
async function unsubscribeLocally(subscription: PushSubscription): Promise<void> {
  const done = await subscription.unsubscribe().catch(() => false)
  if (done) forgetOwner()
}

// Turn notifications off from the settings: server first while the session is valid, then the browser.
export async function unsubscribeFromPush(memberId?: number | string): Promise<void> {
  if (memberId != null) markOff(memberId)
  const subscription = await currentSubscription()
  if (!subscription) {
    forgetOwner()
    return
  }
  await deleteOnServer(subscription.endpoint)
  await unsubscribeLocally(subscription)
}

// Logout while the session is still valid. The server DELETE and the browser unsubscribe start
// together, each with its own deadline, so a slow network can neither hold logout up nor leave the
// browser subscribed because the first step was slow. The server also drops the device when the
// session ends, so a failed DELETE does not leave a live binding behind.
export async function releasePushDeviceOnLogout(timeoutMs = 3000): Promise<void> {
  const subscription = await currentSubscription()
  if (!subscription) {
    forgetOwner()
    return
  }
  await Promise.allSettled([
    withTimeout(deleteOnServer(subscription.endpoint), timeoutMs),
    withTimeout(unsubscribeLocally(subscription), timeoutMs),
  ])
}

// The session is already gone (expired, revoked, ended in another tab): the server would refuse the
// DELETE, so only the browser side is stopped.
export async function releasePushDeviceLocally(): Promise<void> {
  try {
    const subscription = await currentSubscription()
    if (!subscription) {
      forgetOwner()
      return
    }
    await unsubscribeLocally(subscription)
  } catch {
    // Retried on the next load.
  }
}

// A different member is signed in than the one who enabled notifications here (or nobody is
// recorded): the subscription must not keep delivering to this browser under the new session.
export async function releasePushIfForeign(memberId: number | string): Promise<void> {
  if (!isPushSupported()) return
  // The owner keeps the device, unless they switched it off and the browser still holds it.
  if (isOwner(memberId) && !isOff(memberId)) return
  await releasePushDeviceLocally()
}

// Only the member who enabled notifications on this browser gets it re-registered automatically.
export async function rebindExistingSubscription(memberId: number | string): Promise<void> {
  if (!isOwner(memberId) || isOff(memberId)) return
  const startedSession = sessionGeneration().session
  const subscription = await currentSubscription()
  if (!subscription || Notification.permission !== 'granted') return
  try {
    const { publicKey } = (await request('/api/web-push/public-key')) as { publicKey: string }
    const registration = await navigator.serviceWorker.ready
    const ensured = await ensureSubscription(registration, publicKey)
    if (sessionGeneration().session !== startedSession || !isOwner(memberId)) return
    await requestNoContent('/api/web-push/subscriptions', {
      method: 'POST',
      body: JSON.stringify(toServerBody(ensured.subscription, memberId)),
    })
  } catch {
    // Best effort.
  }
}
