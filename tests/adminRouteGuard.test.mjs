// setupDom MUST come first: react-dom/client needs window/document on globalThis.
import './setupDom.mjs'
import assert from 'node:assert/strict'
import { act, createElement as h } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AuthContext } from '../src/contexts/useAuth.ts'
import { PERMISSIONS_WAIT_MS, RequireAdmin, RequireAuth } from '../src/routes/guards.tsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const ADMIN_PANEL = '운영 패널 본문'

// Mounts /admin behind RequireAdmin with a hand-built auth context value, the way a hard
// reload of the URL does. `permissions: null` is "the server has not answered yet".
async function mountAdminRoute(auth) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  const tree = (value) => h(
    MemoryRouter,
    { initialEntries: ['/admin'] },
    h(
      AuthContext.Provider,
      { value: { loading: false, authError: null, permissions: null, ...value } },
      h(
        Routes,
        null,
        h(Route, { path: '/admin', element: h(RequireAdmin, null, h('p', null, ADMIN_PANEL)) }),
        h(Route, { path: '/members', element: h(RequireAuth, null, h('p', null, 'MEMBER_PANEL')) }),
        h(Route, { path: '/login', element: h('p', null, 'LOGIN_SCREEN') }),
        h(Route, { path: '/', element: h('p', null, 'HOME_SCREEN') }),
      ),
    ),
  )
  await act(async () => { root.render(tree(auth)) })
  return {
    text: () => container.textContent,
    update: (next) => act(async () => { root.render(tree(next)) }),
    unmount: () => act(async () => { root.unmount(); container.remove() }),
  }
}

// A transient session check keeps the requested route and offers a retry.
for (const route of ['/admin', '/members']) {
  let retried = 0
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => root.render(h(MemoryRouter, { initialEntries: [route] }, h(AuthContext.Provider, {
    value: { user: null, loading: false, authError: { message: 'Unavailable' }, retryAuth: () => { retried += 1 } },
  }, h(Routes, null,
    h(Route, { path: '/admin', element: h(RequireAdmin, null, h('p', null, ADMIN_PANEL)) }),
    h(Route, { path: '/members', element: h(RequireAuth, null, h('p', null, 'MEMBER_PANEL')) }),
    h(Route, { path: '/login', element: h('p', null, 'LOGIN_SCREEN') }),
  )))))
  assert.match(container.textContent, /로그인 상태를 확인하지 못했어요/)
  assert.doesNotMatch(container.textContent, /LOGIN_SCREEN/)
  await act(async () => container.querySelector('button').click())
  assert.equal(retried, 1)
  await act(async () => { root.unmount(); container.remove() })
}

const member = { studentId: '2024123456', name: '회원', role: 'USER' }
const officer = { studentId: '2023123456', name: '임원', role: 'OFFICER' }

// Auth still resolving: neither redirect nor panel.
{
  const page = await mountAdminRoute({ user: null, loading: true })
  assert.match(page.text(), /로그인 상태를 확인하는 중/)
  await page.unmount()
}

// Logged out: straight to the login screen, without waiting on permissions that will never load.
{
  const page = await mountAdminRoute({ user: null })
  assert.equal(page.text(), 'LOGIN_SCREEN')
  await page.unmount()
}

// Even a role whose defaults admit the panel waits for effective permissions.
{
  const page = await mountAdminRoute({ user: officer })
  assert.match(page.text(), /권한을 확인하는 중/)
  await page.unmount()
}

// The regression: a 회원 the 회장 granted archive.delete in the matrix. The role defaults deny
// the panel, so the guard must hold the verdict until the real permissions arrive instead of
// redirecting home before the server responds.
{
  const page = await mountAdminRoute({ user: member })
  assert.match(page.text(), /권한을 확인하는 중/)
  await page.update({ user: member, permissions: ['club_room.view', 'archive.delete'] })
  assert.equal(page.text(), ADMIN_PANEL)
  await page.unmount()
}

// Same wait, but the server confirms the member has no operations permission: redirect home.
{
  const page = await mountAdminRoute({ user: member })
  assert.match(page.text(), /권한을 확인하는 중/)
  await page.update({ user: member, permissions: ['club_room.view', 'community.anonymous_board'] })
  assert.equal(page.text(), 'HOME_SCREEN')
  await page.unmount()
}

// Permissions already loaded and every operations permission revoked from the role.
{
  const page = await mountAdminRoute({ user: officer, permissions: ['club_room.view'] })
  assert.equal(page.text(), 'HOME_SCREEN')
  await page.unmount()
}

// /api/permissions/me failed: the context reports the request as settled with no answer. There
// is nothing left to wait for, so the guard denies access.
{
  const denied = await mountAdminRoute({ user: member, permissions: null, permissionsSettled: true })
  assert.equal(denied.text(), 'HOME_SCREEN')
  await denied.unmount()
  const admitted = await mountAdminRoute({ user: officer, permissions: null, permissionsSettled: true })
  assert.equal(admitted.text(), 'HOME_SCREEN')
  await admitted.unmount()
}

// /api/permissions/me never answers at all: the wait is bounded, and the guard then falls back
// to a denial rather than hanging. The wait is the only timer of that length, so
// capture it instead of sleeping through it.
{
  const realSetTimeout = globalThis.setTimeout
  let expireWait = null
  globalThis.setTimeout = (callback, delay, ...args) => {
    if (delay !== PERMISSIONS_WAIT_MS) return realSetTimeout(callback, delay, ...args)
    expireWait = callback
    return 0
  }
  try {
    const page = await mountAdminRoute({ user: member })
    assert.match(page.text(), /권한을 확인하는 중/)
    assert.equal(typeof expireWait, 'function')
    await act(async () => { expireWait() })
    assert.equal(page.text(), 'HOME_SCREEN')
    await page.unmount()
  } finally {
    globalThis.setTimeout = realSetTimeout
  }
}

console.log('admin route guard contract passed')
