// Push + notification-click handlers layered onto the Workbox-generated service
// worker via `workbox.importScripts` (see vite.config.js). This runs in the SW
// global scope as an additive layer — it never touches the precache/offline
// logic Workbox generates. Kept as plain JS since it is served verbatim from
// /public and is not part of the app bundle.
//
// The server sends the standard Web Push payload { title, body, url, tag }.
// The older nested shapes ({ notification, data }) are still understood.

// Only same-origin paths may be opened from a notification; anything else goes home.
function safeTarget(raw) {
  try {
    const url = new URL(raw || '/', self.location.origin)
    return url.origin === self.location.origin ? url.pathname + url.search + url.hash : '/'
  } catch {
    return '/'
  }
}

self.addEventListener('push', (event) => {
  let payload = {}
  try {
    payload = event.data ? event.data.json() : {}
  } catch (err) {
    payload = { body: event.data ? event.data.text() : '' }
  }

  const content = payload.notification || payload
  const data = payload.data || {}
  const title = content.title || "COM's 알림"
  const options = {
    body: content.body || '',
    icon: content.icon || '/coms-logo.png',
    badge: content.badge || '/favicon.svg',
    tag: content.tag || data.tag || undefined,
    data: { url: safeTarget(content.url || data.url || data.link) },
  }

  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const targetUrl = safeTarget(event.notification.data && event.notification.data.url)

  event.waitUntil(
    (async () => {
      const clientList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const client of clientList) {
        const clientUrl = new URL(client.url)
        if (clientUrl.pathname + clientUrl.search + clientUrl.hash === targetUrl && 'focus' in client) {
          return client.focus()
        }
      }
      // No tab on that page: reuse any open tab of the site before opening a new one.
      const anyTab = clientList.find((client) => 'navigate' in client && 'focus' in client)
      if (anyTab) {
        const navigated = await anyTab.navigate(targetUrl).catch(() => null)
        return (navigated || anyTab).focus()
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl)
      return undefined
    })(),
  )
})
