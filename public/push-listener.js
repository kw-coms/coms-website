// Push + notification-click handlers layered onto the Workbox-generated service
// worker via `workbox.importScripts` (see vite.config.js). This runs in the SW
// global scope as an additive layer — it never touches the precache/offline
// logic Workbox generates. Kept as plain JS since it is served verbatim from
// /public and is not part of the app bundle.
//
// The server sends the standard Web Push payload { title, body, url, tag }.
// The older nested shapes ({ notification, data }) are still understood.

// Only same-origin http(s) URLs may be opened from a notification; anything else goes home. Returns
// the fully resolved absolute URL, so what was validated is exactly what gets matched, navigated
// to and opened (a bare "//host/path" would otherwise be re-resolved by the browser as another origin).
function safeTarget(raw) {
  const home = new URL('/', self.location.origin).href
  try {
    if (typeof raw !== 'string' || raw === '' || raw.startsWith('//') || raw.includes('\\')) return home
    const url = new URL(raw, self.location.origin)
    if (url.origin !== self.location.origin || (url.protocol !== 'https:' && url.protocol !== 'http:')) return home
    return url.href
  } catch {
    return home
  }
}

self.addEventListener('push', (event) => {
  let payload = {}
  try {
    payload = event.data ? event.data.json() : {}
  } catch (err) {
    payload = { body: event.data ? event.data.text() : '' }
  }
  // JSON can parse to null, a string or a number; none of those has properties to read.
  if (payload === null || typeof payload !== 'object') payload = { body: payload == null ? '' : String(payload) }

  const content = payload.notification && typeof payload.notification === 'object' ? payload.notification : payload
  const data = payload.data && typeof payload.data === 'object' ? payload.data : {}
  const title = content.title || "COM's 알림"
  const options = {
    body: content.body || '',
    // Always our own assets: an icon URL from a payload would be fetched by the browser on display.
    icon: '/icon-192.png',
    badge: '/icon-192.png',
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
      // Focus a tab that is already on this page; never steer an unrelated tab (it may hold a draft).
      for (const client of clientList) {
        if (client.url === targetUrl && 'focus' in client) return client.focus()
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl)
      return undefined
    })(),
  )
})
