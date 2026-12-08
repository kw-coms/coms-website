import { request, requestNoContent } from './apiClient'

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
}

// What the settings control should show. iOS Safari only exposes push to a site that was added to
// the home screen, so there an unsupported browser gets an install hint instead of a dead end.
export function resolvePushState(env: PushEnvironment): PushUiState {
  if (!env.supported) return env.ios && !env.standalone ? 'ios-install' : 'unsupported'
  if (env.permission === 'denied') return 'denied'
  return env.subscribed && env.permission === 'granted' ? 'on' : 'off'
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

export async function readPushEnvironment(): Promise<PushEnvironment> {
  const supported = isPushSupported()
  return {
    supported,
    ios: isIos(),
    standalone: isStandalone(),
    permission: supported ? Notification.permission : 'unsupported',
    subscribed: supported ? (await currentSubscription()) !== null : false,
  }
}

function toServerKeys(subscription: PushSubscription) {
  const json = subscription.toJSON()
  return { endpoint: json.endpoint, keys: { p256dh: json.keys?.p256dh, auth: json.keys?.auth } }
}

function applicationServerKey(publicKey: string): Uint8Array {
  const padded = publicKey.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(publicKey.length / 4) * 4, '=')
  const raw = atob(padded)
  return Uint8Array.from(raw, (char) => char.charCodeAt(0))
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

export type PushSubscribeResult =
  | { status: 'subscribed' }
  | { status: 'denied' }
  | { status: 'unavailable' }
  | { status: 'error'; message: string }

// Must be invoked from an explicit user gesture: Notification.requestPermission only shows a real
// prompt inside one. Never call this on load.
export async function subscribeToPush(memberId: number | string): Promise<PushSubscribeResult> {
  if (!isPushSupported()) return { status: 'unavailable' }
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
    const existing = await registration.pushManager.getSubscription()
    const subscription = existing ?? await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: applicationServerKey(publicKey) as BufferSource,
    })
    if (!existing) created = subscription
    await requestNoContent('/api/web-push/subscriptions', {
      method: 'POST',
      body: JSON.stringify(toServerKeys(subscription)),
    })
    rememberOwner(memberId)
    return { status: 'subscribed' }
  } catch (err) {
    // Keep the browser and the server in agreement: no half-registered device.
    await created?.unsubscribe().catch(() => false)
    const message = err instanceof Error && err.message ? err.message : '알림을 켜지 못했습니다. 잠시 뒤 다시 시도해 주세요.'
    return { status: 'error', message }
  }
}

// Stops this browser from receiving, asking the server to forget the device first when the
// session can still do that. Never throws: a failed DELETE must not block logout or the local stop.
export async function unsubscribeFromPush({ server = true }: { server?: boolean } = {}): Promise<void> {
  forgetOwner()
  const subscription = await currentSubscription()
  if (!subscription) return
  if (server) {
    try {
      await requestNoContent('/api/web-push/subscriptions', {
        method: 'DELETE',
        body: JSON.stringify({ endpoint: subscription.endpoint }),
      })
    } catch {
      // The server prunes a dead endpoint on its next send; the device still stops below.
    }
  }
  await subscription.unsubscribe().catch(() => false)
}

// Logout while the session is still valid: bounded so a slow network cannot hold logout up.
export async function releasePushDeviceOnLogout(): Promise<void> {
  await Promise.race([
    unsubscribeFromPush().catch(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, 6000)),
  ])
}

// The session is already gone (expired, revoked, ended in another tab): the server would refuse the
// DELETE, so only the browser side is stopped.
export function releasePushDeviceLocally(): Promise<void> {
  return unsubscribeFromPush({ server: false }).catch(() => undefined)
}

// Only the member who enabled notifications on this browser gets it re-registered automatically.
export async function rebindExistingSubscription(memberId: number | string): Promise<void> {
  if (!isOwner(memberId)) return
  const subscription = await currentSubscription()
  if (!subscription || Notification.permission !== 'granted') return
  try {
    await requestNoContent('/api/web-push/subscriptions', {
      method: 'POST',
      body: JSON.stringify(toServerKeys(subscription)),
    })
  } catch {
    // Best effort.
  }
}
