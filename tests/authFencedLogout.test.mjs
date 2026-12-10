// A tab fenced by another tab's login or logout still shows its member. Logging out from it must first ask
// the server whose session the shared cookies carry, and never end or re-claim another account's session.
import './setupDom.mjs'
import assert from 'node:assert/strict'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'

Object.defineProperty(globalThis, 'localStorage', { value: window.localStorage, configurable: true })
const { AuthProvider } = await import('../src/contexts/AuthContext.tsx')
const { useAuth } = await import('../src/contexts/useAuth.ts')
const { ToastHost } = await import('../src/components/common/Toast.tsx')
const tab = await import('../src/utils/memberSession.ts')
const otherTab = await import('../src/utils/memberSession.ts?other-tab')

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const realSetTimeout = globalThis.setTimeout
globalThis.setTimeout = (...args) => {
  const timer = realSetTimeout(...args)
  timer.unref?.()
  return timer
}

const MEMBER = { id: 7, studentId: '2026000001', name: '홍길동', role: 'USER', emailVerified: true }
const OTHER = { id: 8, studentId: '2026000002', name: '다른 회원', role: 'USER', emailVerified: true }
const OWNER_KEY = 'kwcoms-member-owner:v1'
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

let cookiesBelongTo = MEMBER
let answerMe = () => (cookiesBelongTo ? json(200, cookiesBelongTo) : json(401, {}))
let answerLogout = () => new Response(null, { status: 204 })
const calls = []
globalThis.fetch = async (url, options = {}) => {
  const path = String(url)
  calls.push(`${options.method || 'GET'} ${path}`)
  if (path === '/api/auth/me') return answerMe()
  if (path === '/api/auth/logout') return answerLogout()
  if (path === '/api/auth/refresh') return cookiesBelongTo ? new Response(null, { status: 204 }) : json(401, {})
  if (path === '/api/permissions/me') return json(200, { permissions: [] })
  return json(200, [])
}

let auth
function Probe() {
  auth = useAuth()
  return null
}
async function settle(ready, label) {
  for (let turn = 0; turn < 100; turn += 1) {
    if (ready()) return
    await act(async () => { await new Promise((resolve) => setImmediate(resolve)) })
  }
  assert.fail(`timed out waiting for ${label}`)
}
const toastCount = (text) => [...document.querySelectorAll('.coms-toast')].filter((toast) => toast.textContent.includes(text)).length
const logoutRequests = () => calls.filter((call) => call === 'POST /api/auth/logout').length
const broadcasts = []
const listener = new BroadcastChannel('coms:auth:logout')
listener.onmessage = (event) => broadcasts.push(event.data)

async function signIn() {
  cookiesBelongTo = MEMBER
  document.cookie = 'comsSession=1; Path=/'
  await act(async () => { await auth.login(MEMBER) })
  await settle(() => auth.user?.studentId === MEMBER.studentId, 'sign-in')
  assert.equal(tab.isMemberSessionCurrent(MEMBER.studentId), true)
}
// Another tab signs in: the shared owner record moves on and this tab is fenced while still showing the member.
function otherTabSignsIn(member) {
  cookiesBelongTo = member
  otherTab.setMemberSessionOwner(member.studentId, true)
  assert.equal(tab.isMemberSessionFenced(MEMBER.studentId), true)
  assert.equal(auth.user?.studentId, MEMBER.studentId)
}
async function logout() {
  let result
  await act(async () => { result = await auth.logout() })
  return result
}

document.cookie = 'comsSession=1; Path=/'
const root = createRoot(document.body.appendChild(document.createElement('div')))
await act(async () => { root.render(createElement(AuthProvider, null, createElement(Probe), createElement(ToastHost))) })
await settle(() => auth.user?.studentId === MEMBER.studentId, 'the initial session')

// 1. The same account signed in again elsewhere: this tab takes the session back and logs out.
await signIn()
otherTabSignsIn(MEMBER)
calls.length = 0
assert.equal(await logout(), true)
assert.ok(calls.indexOf('GET /api/auth/me') > -1 && calls.indexOf('GET /api/auth/me') < calls.indexOf('POST /api/auth/logout'),
  'asks who the cookies belong to, then logs out')
assert.equal(auth.user, null)

// 2. The same account, but the logout request fails: the tab is fenced again, exactly as before the click.
await signIn()
otherTabSignsIn(MEMBER)
answerLogout = () => json(503, {})
assert.equal(await logout(), false)
assert.equal(auth.user?.studentId, MEMBER.studentId, 'still signed in on screen, as on the server')
assert.equal(toastCount('로그아웃하지 못했습니다'), 1)
assert.equal(tab.isMemberSessionCurrent(MEMBER.studentId), false, 'the failed logout does not leave the tab un-fenced')
assert.equal(tab.isMemberSessionFenced(MEMBER.studentId), true)
answerLogout = () => new Response(null, { status: 204 })

// 3. A different account signed in elsewhere: no logout request, the shared owner and session hint stay that account's.
await signIn()
otherTabSignsIn(OTHER)
const ownerRecord = localStorage.getItem(OWNER_KEY)
calls.length = 0
broadcasts.length = 0
assert.equal(await logout(), true)
assert.equal(logoutRequests(), 0, 'never ends the other account\'s session')
assert.equal(localStorage.getItem(OWNER_KEY), ownerRecord, 'never re-claims the shared owner')
assert.equal(otherTab.isMemberSessionCurrent(OTHER.studentId), true, 'the other tab keeps its session')
assert.ok(document.cookie.includes('comsSession=1'), 'the other account\'s session hint stays')
assert.equal(auth.user, null, 'this tab shows the signed-out shell')
assert.equal(toastCount('이 탭의 로그인은 이미 끝난 상태였습니다'), 1)

// 4. The session ended (401): same signed-out shell, no logout request, no broadcast to other tabs, no expiry toast.
await signIn()
otherTabSignsIn(OTHER)
cookiesBelongTo = null
calls.length = 0
broadcasts.length = 0
assert.equal(await logout(), true)
await act(async () => { await new Promise((resolve) => setImmediate(resolve)) })
assert.equal(logoutRequests(), 0)
assert.equal(auth.user, null)
assert.deepEqual(broadcasts, [], 'other tabs are not told to log out')
assert.equal(toastCount('로그인이 만료되었습니다'), 0)
assert.equal(toastCount('이 탭의 로그인은 이미 끝난 상태였습니다'), 2)

// 5. The check itself cannot reach the server: nothing changes, and the member is asked to try again.
await signIn()
otherTabSignsIn(MEMBER)
answerMe = () => { throw new TypeError('Failed to fetch') }
const before = localStorage.getItem(OWNER_KEY)
calls.length = 0
assert.equal(await logout(), false)
assert.equal(logoutRequests(), 0)
assert.equal(localStorage.getItem(OWNER_KEY), before)
assert.equal(auth.user?.studentId, MEMBER.studentId)
assert.equal(tab.isMemberSessionFenced(MEMBER.studentId), true)
assert.equal(toastCount('로그인 상태를 확인하지 못했습니다'), 1)

listener.close()
await act(async () => { root.unmount() })
console.log('fenced tab logout passed')
