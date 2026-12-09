// A failed load of a detail deep link is not "no such item": only a 404 may redirect to the list.
import './setupDom.mjs'
import assert from 'node:assert/strict'
import { act, createElement as h } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { AuthContext } from '../src/contexts/useAuth.ts'
import Community from '../src/pages/Community.tsx'
import Notices from '../src/pages/Notices.tsx'
import Archive from '../src/pages/Archive.tsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} })
window.HTMLElement.prototype.scrollIntoView = () => {}
globalThis.CustomEvent = window.CustomEvent

let detailStatus = 404
const calls = []
globalThis.fetch = async (url) => {
  const path = String(url)
  calls.push(path)
  if (/\/api\/(notices|community\/posts)\/\d+$/.test(path) || ([403, 500].includes(detailStatus) && path === '/api/files')) {
    if (detailStatus === 200) return Response.json({ id: 5, title: '불러온 글', content: '본문', category: 'GENERAL', createdAt: '2026-06-18T08:00:00' })
    return Response.json({ message: 'x' }, { status: detailStatus })
  }
  return Response.json([])
}

const host = document.createElement('div')
document.body.append(host)
const root = createRoot(host)
const auth = { user: null, loading: false, permissions: [], permissionsSettled: true }
const Where = () => h('output', { 'data-path': useLocation().pathname })
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 150)) })
const mount = async (entry) => {
  await act(async () => {
    root.render(h(MemoryRouter, { key: entry + detailStatus, initialEntries: [entry] },
      h(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } }) },
        h(AuthContext.Provider, { value: auth },
          h(Routes, null,
            h(Route, { path: '/community/:id', element: h(Community, { onBack() {} }) }),
            h(Route, { path: '/notices/:id', element: h(Notices) }),
            h(Route, { path: '/resources/:id', element: h(Archive, { onBack() {} }) }),
            h(Route, { path: '*', element: h(Where) }))))))
    await new Promise((resolve) => setTimeout(resolve, 150))
  })
  await settle()
}
const path = () => host.querySelector('output')?.dataset.path
const retryButton = () => host.querySelector('.coms-error-state-retry')

for (const [entry, list] of [['/community/5', '/community'], ['/notices/5', '/notices'], ['/resources/5', '/resources']]) {
  detailStatus = 404
  await mount(entry)
  assert.equal(path(), list, `${entry}: a 404 goes back to the list`)

  if (entry !== '/resources/5') { // the archive has no per-file request: its list is what fails
    detailStatus = 410
    await mount(entry)
    assert.equal(path(), list, `${entry}: a 410 goes back to the list like a 404`)
  }

  detailStatus = 403
  await mount(entry)
  assert.equal(path(), undefined, `${entry}: a 403 stays on the page`)
  assert.ok(host.querySelector('.coms-error-state'), `${entry}: a 403 shows the error state`)
  assert.equal(host.querySelector(`.coms-error-state a[href="${list}"]`)?.textContent, '목록으로', `${entry}: the error state links back to the list`)

  detailStatus = 500
  await mount(entry)
  assert.equal(path(), undefined, `${entry}: a 500 stays on the page`)
  assert.ok(host.querySelector('.coms-error-state'), `${entry}: a 500 shows the error state`)
  assert.ok(retryButton(), `${entry}: the error state offers a retry`)
  assert.ok(host.querySelector(`.coms-error-state a[href="${list}"]`), `${entry}: a 500 also links back to the list`)

  detailStatus = 200
  calls.length = 0
  await act(async () => { retryButton().click(); await new Promise((resolve) => setTimeout(resolve, 150)) })
  assert.ok(calls.length > 0, `${entry}: retry requests again`)
  assert.equal(host.querySelector('.coms-error-state'), null, `${entry}: the error state clears after a successful retry`)
}

await act(async () => root.unmount())
host.remove()
console.log('detail load failure tests passed')
