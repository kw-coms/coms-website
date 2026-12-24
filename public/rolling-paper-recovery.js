// Part of the service worker (workbox.importScripts in vite.config.js). Safe to delete after February 2027.
//
// A browser that last visited before the rolling paper or the party games existed still has a worker that answers
// /snowdrop/ or /party/ with the site's own shell, so a link in a chat led straight to "page not found" until a manual
// reload. When this worker replaces such a one, it opens those pages again. It must leave every other tab alone, above
// all the apps themselves: someone may be writing a letter or playing there.

// Each app with an empty cache that says: the worker in charge knows it. Written from the first version that does.
const APPS = { '/snowdrop/': 'coms-rolling-paper-known', '/party/': 'coms-party-known' }
let missing = []

// Before that mark there is only the replaced build itself, still in the precache: does the code its page loads mention
// the app? Without an answer the tabs are left alone.
async function olderSiteKnows(path) {
  if (await caches.has(APPS[path])) return true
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
    if (code.length > 0) return code.some((text) => text.includes(path))
  }
  return true
}

self.addEventListener('install', (event) => {
  if (!self.registration.active) return
  const paths = Object.keys(APPS)
  event.waitUntil(Promise.all(paths.map(olderSiteKnows)).then((known) => { missing = paths.filter((_, i) => !known[i]) }, () => {}))
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const mark of Object.values(APPS)) await caches.open(mark)
    if (missing.length === 0) return
    await self.clients.claim()
    for (const client of await self.clients.matchAll({ type: 'window' })) {
      const url = new URL(client.url)
      if (!missing.some((path) => `${url.pathname}/`.startsWith(path))) continue
      // An invitation ends in the room's number (/party/#1234). Opening the very same address again would only jump to
      // that place in the page that is there, so the address has to differ.
      if (url.hash) url.searchParams.set('again', '1')
      // Not awaited: the new page is requested through this worker, which answers only once it is active.
      client.navigate(url.href).catch(() => {})
    }
  })())
})
