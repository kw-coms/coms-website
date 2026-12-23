// Part of the service worker (workbox.importScripts in vite.config.js). Safe to delete after February 2027.
//
// A browser that last visited before the rolling paper existed still has a worker that answers /snowdrop/ with the
// site's own shell, so a link in a chat led straight to "page not found" until a manual reload. When this worker
// replaces such a one, it opens those pages again. It must leave every other tab alone, above all the rolling paper
// itself: someone may be writing a letter there.
let replacesOlderSite = false

// The build being replaced is still in the precache. If its code knows /snowdrop/, its worker did too.
async function olderSiteKnowsRollingPaper() {
  for (const name of await caches.keys()) {
    if (!name.includes('-precache-')) continue
    const cache = await caches.open(name)
    for (const request of await cache.keys()) {
      if (!new URL(request.url).pathname.endsWith('.js')) continue
      const response = await cache.match(request)
      if (response && (await response.text()).includes('/snowdrop/')) return true
    }
  }
  return false
}

self.addEventListener('install', (event) => {
  if (!self.registration.active) return
  event.waitUntil(olderSiteKnowsRollingPaper().then((knows) => { replacesOlderSite = !knows }, () => {}))
})

self.addEventListener('activate', (event) => {
  if (!replacesOlderSite) return
  event.waitUntil((async () => {
    await self.clients.claim()
    for (const client of await self.clients.matchAll({ type: 'window' })) {
      // Not awaited: the new page is requested through this worker, which answers only once it is active.
      if (/^\/snowdrop(\/|$)/.test(new URL(client.url).pathname)) client.navigate(client.url).catch(() => {})
    }
  })())
})
