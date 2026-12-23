// Part of the service worker (workbox.importScripts in vite.config.js). Safe to delete after February 2027.
//
// A browser that last visited before the rolling paper existed still has a worker that answers /snowdrop/ with the
// site's own shell, so a link in a chat led straight to "page not found" until a manual reload. When this worker
// replaces such a one, it opens those pages again. It must leave every other tab alone, above all the rolling paper
// itself: someone may be writing a letter there.
let replacesOlderSite = false

// An empty cache that says: the worker in charge knows /snowdrop/. Written from this version on.
const KNOWN = 'coms-rolling-paper-known'

// Before that mark there is only the replaced build itself, still in the precache: does the code its page loads mention
// /snowdrop/? Without an answer the tabs are left alone.
async function olderSiteKnowsRollingPaper() {
  if (await caches.has(KNOWN)) return true
  for (const name of await caches.keys()) {
    if (!name.includes('-precache-')) continue
    const cache = await caches.open(name)
    const entries = await cache.keys()
    const pathOf = (request) => new URL(request.url).pathname
    // Entries keep the order they were written in, so the first page is the replaced build's, also when an earlier
    // attempt to install this one was cut off halfway.
    const page = entries.find((request) => pathOf(request) === '/index.html')
    if (!page) continue
    const html = await (await cache.match(page)).text()
    const scripts = entries.filter((request) => pathOf(request).endsWith('.js') && html.includes(pathOf(request)))
    const code = await Promise.all(scripts.map(async (request) => (await cache.match(request)).text()))
    if (code.length > 0) return code.some((text) => text.includes('/snowdrop/'))
  }
  return true
}

self.addEventListener('install', (event) => {
  if (!self.registration.active) return
  event.waitUntil(olderSiteKnowsRollingPaper().then((knows) => { replacesOlderSite = !knows }, () => {}))
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    await caches.open(KNOWN)
    if (!replacesOlderSite) return
    await self.clients.claim()
    for (const client of await self.clients.matchAll({ type: 'window' })) {
      // Not awaited: the new page is requested through this worker, which answers only once it is active.
      if (/^\/snowdrop(\/|$)/.test(new URL(client.url).pathname)) client.navigate(client.url).catch(() => {})
    }
  })())
})
