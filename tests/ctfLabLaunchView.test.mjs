import './setupDom.mjs'

import assert from 'node:assert/strict'
import { mock } from 'node:test'
import { act, createElement as h } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { CtfLabLaunchView } from '../src/pages/ctf/CtfLabLaunchView.tsx'
import { loadRun, saveRun } from '../src/pages/ctf/ctfLabs.ts'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
globalThis.localStorage = window.localStorage
mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1_000_000 })

const ID = '0123456789abcdef'
const MIN = 60_000
const OWNER = '2024000001'
const KEY = `coms-ctf-lab:v1:${OWNER}:sample`
const host = document.createElement('div')
document.body.append(host)
const root = createRoot(host)

const apiError = (status, extra = {}) => Object.assign(new Error(`HTTP ${status}`), { status }, extra)
const text = () => host.textContent.replace(/\s+/g, ' ')
const button = (name) => [...host.querySelectorAll('button')].find((item) => item.textContent.includes(name))
const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)) })
const run = (id = ID, expiresIn = 30 * MIN) => ({ id, expiresAt: Date.now() + expiresIn, activityAt: Date.now() })

function fakeApi(overrides = {}) {
  const calls = { start: 0, probe: [], go: [], current: 0 }
  return {
    calls,
    go: (path) => { calls.go.push(path) },
    start: async () => { calls.start++; return { id: ID, labId: 'sample', expiresAt: Date.now() + 60 * MIN, path: '' } },
    stop: async () => {},
    current: async () => { calls.current++; return null },
    probe: async (id) => { calls.probe.push(id) },
    ...overrides,
  }
}
async function mount(api, owner = OWNER) {
  await act(async () => {
    root.render(h(MemoryRouter, null, h(CtfLabLaunchView, { owner, labId: 'sample', number: 7, title: '실습 환경 확인', problem: '/study/ctf/7', api, go: api.go, labTitle: (id) => (id === 'web-csrf' ? 'CSRF 토큰' : undefined), checkMs: 50 })))
  })
  await flush()
}
async function reset() {
  await act(async () => root.render(null))
  localStorage.clear()
}

// --- a remembered run the server still knows: straight to the lab, nothing started
{
  saveRun(OWNER, 'sample', run())
  const api = fakeApi()
  await mount(api)
  assert.deepEqual(api.calls.probe, [ID])
  assert.deepEqual(api.calls.go, [`/ctf-lab/i/${ID}/`])
  assert.equal(api.calls.start, 0)
  await reset()
}

// --- the server says it has ended (401 or 404): the record is deleted and the start screen shows
for (const status of [401, 404]) {
  saveRun(OWNER, 'sample', run())
  const api = fakeApi({ probe: async (id) => { api.calls.probe.push(id); throw apiError(status) } })
  await mount(api)
  assert.deepEqual(api.calls.go, [])
  assert.equal(localStorage.getItem(KEY), null, `${status} forgets the run`)
  assert.ok(button('실습 시작'), `${status} offers a new start`)
  assert.equal(host.querySelector('[role="alert"]'), null)
  await reset()
}

// --- a probe that cannot be answered says nothing about the lab: error shown, record kept, start still possible
{
  saveRun(OWNER, 'sample', run())
  const api = fakeApi({ probe: async () => { throw Object.assign(new Error('offline'), { isNetworkError: true }) } })
  await mount(api)
  assert.match(host.querySelector('[role="alert"]').textContent, /연결하지 못했어요/)
  assert.equal(loadRun(OWNER, 'sample').id, ID, 'the record stays')
  assert.deepEqual(api.calls.go, [])
  assert.ok(button('실습 시작'))
  await reset()
}
{
  saveRun(OWNER, 'sample', run())
  const api = fakeApi({ probe: async () => { throw apiError(503) } })
  await mount(api)
  assert.ok(host.querySelector('[role="alert"]'))
  assert.equal(loadRun(OWNER, 'sample').id, ID, 'a 5xx keeps the record too')
  await reset()
}

// --- another member's record is never used
{
  saveRun('2024000002', 'sample', run())
  const api = fakeApi()
  await mount(api)
  assert.deepEqual(api.calls.probe, [])
  assert.deepEqual(api.calls.go, [])
  assert.ok(button('실습 시작'))
  assert.ok(localStorage.getItem('coms-ctf-lab:v1:2024000002:sample'), 'and it is left to its owner')
  await reset()
}

// --- a malformed record is ignored and deleted; so is an expired one
for (const [label, value] of [
  ['path-like id', { id: '../x', expiresAt: Date.now() + 30 * MIN, activityAt: Date.now() }],
  ['uppercase id', { id: 'ABCDEF0123456789', expiresAt: Date.now() + 30 * MIN, activityAt: Date.now() }],
  ['no expiry', { id: ID, activityAt: Date.now() }],
  ['expired', run(ID, -1000)],
]) {
  localStorage.setItem(KEY, JSON.stringify(value))
  const api = fakeApi()
  await mount(api)
  assert.deepEqual(api.calls.probe, [], `${label}: no probe`)
  assert.deepEqual(api.calls.go, [], `${label}: no redirect`)
  assert.equal(localStorage.getItem(KEY), null, `${label}: deleted`)
  assert.ok(button('실습 시작'), `${label}: start screen`)
  await reset()
}
{
  localStorage.setItem(KEY, 'not json')
  await mount(fakeApi())
  assert.equal(localStorage.getItem(KEY), null, 'garbage is deleted')
  await reset()
}

// --- a blank owner reads, writes and starts nothing
{
  localStorage.setItem('coms-ctf-lab:v1::sample', JSON.stringify(run()))
  const api = fakeApi()
  await mount(api, '')
  assert.deepEqual(api.calls.probe, [])
  assert.deepEqual(api.calls.go, [])
  assert.equal(api.calls.start, 0)
  assert.equal(button('실습 시작'), undefined, 'no start button until the member is known')
  assert.equal(localStorage.length, 1, 'storage untouched')
  // A lab nothing has stored yet: without the guard this would add a key.
  saveRun('', 'fresh-lab', run())
  assert.equal(localStorage.getItem('coms-ctf-lab:v1::fresh-lab'), null, 'saveRun is a no-op without an owner')
  assert.equal(localStorage.length, 1, 'no key was added')
  assert.equal(loadRun('', 'sample'), null, 'and loadRun reads nothing even where a record sits')
  await reset()
}

// --- start: the address is kept and the page goes to the lab
{
  const api = fakeApi()
  await mount(api)
  assert.match(text(), /다른 기기나 브라우저에서 실행 중인 실습이 있으면 새로 시작할 때 그 실습은 닫혀요/)
  assert.equal(host.querySelector('section').getAttribute('aria-busy'), 'false')
  await act(async () => button('실습 시작').click())
  await flush()
  assert.equal(api.calls.start, 1)
  assert.deepEqual(api.calls.go, [`/ctf-lab/i/${ID}/`])
  assert.equal(loadRun(OWNER, 'sample').id, ID)
  await reset()
}

// --- while starting: busy, announced, not startable twice
{
  let release
  const api = fakeApi({ start: () => new Promise((resolve) => { release = () => resolve({ id: ID, labId: 'sample', expiresAt: Date.now() + 60 * MIN, path: '' }) }) })
  await mount(api)
  await act(async () => button('실습 시작').click())
  assert.equal(host.querySelector('section').getAttribute('aria-busy'), 'true')
  assert.match(host.querySelector('[role="status"]').textContent, /준비하는 중/)
  assert.equal(button('시작하는 중').disabled, true)
  await act(async () => { release(); await new Promise((resolve) => setTimeout(resolve, 5)) })
  assert.equal(api.calls.go.length, 1)
  await reset()
}

// --- the answer arrives after the page is gone: nothing is saved and nowhere is navigated
{
  let release
  const api = fakeApi({ start: () => new Promise((resolve) => { release = () => resolve({ id: ID, labId: 'sample', expiresAt: Date.now() + 60 * MIN, path: '' }) }) })
  await mount(api)
  await act(async () => button('실습 시작').click())
  await act(async () => root.render(null))
  await act(async () => { release(); await new Promise((resolve) => setTimeout(resolve, 5)) })
  assert.deepEqual(api.calls.go, [], 'no navigation after unmount')
  assert.equal(localStorage.getItem(KEY), null, 'no record after unmount')
  await reset()
}

// --- a bad answer from the server is an error, not a redirect
{
  const api = fakeApi({ start: async () => ({ id: '../../evil', labId: 'sample', expiresAt: Date.now() + MIN, path: 'https://evil.example/' }) })
  await mount(api)
  await act(async () => button('실습 시작').click())
  await flush()
  assert.deepEqual(api.calls.go, [])
  assert.ok(host.querySelector('[role="alert"]'))
  await reset()
}

// --- 429 / busy: the button waits out Retry-After with a live countdown, then works again
{
  let attempts = 0
  const api = fakeApi({ start: async () => { attempts++; if (attempts === 1) throw apiError(429, { retryAfterSec: 3 }); return { id: ID, labId: 'sample', expiresAt: Date.now() + 60 * MIN, path: '' } } })
  await mount(api)
  await act(async () => button('실습 시작').click())
  await flush()
  assert.match(host.querySelector('[role="alert"]').textContent, /시작 횟수를 모두 썼어요/)
  assert.match(host.querySelector('[role="alert"]').textContent, /3초 뒤에 다시 시도/)
  assert.equal(button('실습 시작').disabled, true)
  await act(async () => { mock.timers.tick(1000) })
  assert.match(host.querySelector('[role="alert"]').textContent, /2초 뒤에 다시 시도/, 'the countdown moves')
  assert.equal(button('실습 시작').disabled, true)
  await act(async () => { mock.timers.tick(2000) })
  assert.equal(button('실습 시작').disabled, false, 'enabled when it reaches zero')
  await act(async () => button('실습 시작').click())
  await flush()
  assert.equal(api.calls.go.length, 1)
  await reset()
}
{
  const api = fakeApi({ start: async () => { throw apiError(503, { retryAfterSec: 30 }) } })
  await mount(api)
  await act(async () => button('실습 시작').click())
  await flush()
  assert.match(host.querySelector('[role="alert"]').textContent, /자리가 모두 찼어요/)
  assert.equal(button('실습 시작').disabled, true)
  await reset()
}

// --- labs switched off while the page is open: the not-found view with the way back
{
  const api = fakeApi({ start: async () => { throw apiError(404) } })
  await mount(api)
  await act(async () => button('실습 시작').click())
  await flush()
  assert.match(text(), /실습 환경을 찾을 수 없어요/)
  assert.equal(host.querySelector('a[href="/study/ctf/7"]')?.textContent, '문제로 돌아가기')
  await reset()
}

// --- the server's own answer (a lab started on another device): this lab, another lab, none, failure, timeout
{
  const api = fakeApi({ current: async () => ({ id: ID, labId: 'sample', expiresAt: Date.now() + 40 * MIN, path: '' }) })
  await mount(api)
  assert.deepEqual(api.calls.go, [`/ctf-lab/i/${ID}/`], 'this lab is opened')
  assert.equal(loadRun(OWNER, 'sample').id, ID, 'and remembered here')
  assert.equal(api.calls.start, 0)
  await reset()
}
{
  saveRun(OWNER, 'sample', run('fedcba9876543210'))
  const api = fakeApi({ probe: async () => { throw apiError(404) }, current: async () => ({ id: ID, labId: 'sample', expiresAt: Date.now() + 40 * MIN, path: '' }) })
  await mount(api)
  assert.deepEqual(api.calls.go, [`/ctf-lab/i/${ID}/`], 'an ended local record falls through to the server answer')
  assert.equal(loadRun(OWNER, 'sample').id, ID, 'the record is refreshed')
  await reset()
}
{
  saveRun(OWNER, 'sample', run('fedcba9876543210'))
  const api = fakeApi({ probe: async () => { throw apiError(404) }, current: async () => ({ id: ID, labId: 'web-csrf', expiresAt: Date.now() + 40 * MIN, path: '' }) })
  await mount(api)
  assert.deepEqual(api.calls.go, [])
  assert.match(text(), /CSRF 토큰 실습이 실행 중이에요/)
  assert.equal(host.querySelector('a[href="/study/ctf/web-csrf/lab"]')?.textContent, 'CSRF 토큰 실습')
  assert.match(text(), /새로 시작하면 그 실습은 닫혀요/)
  assert.equal(localStorage.getItem(KEY), null, 'a stale record of this lab is cleared')
  assert.ok(button('실습 시작'))
  await reset()
}
{
  saveRun(OWNER, 'sample', run())
  const api = fakeApi({ probe: async () => { throw apiError(401) } })
  await mount(api)
  assert.equal(api.calls.current, 1)
  assert.equal(localStorage.getItem(KEY), null, 'none running: the stale record is gone')
  assert.ok(button('실습 시작'))
  assert.equal(host.querySelector('a[href^="/study/ctf/"][href$="/lab"]'), null)
  assert.equal(button('다시 확인'), undefined)
  await reset()
}
for (const [label, current] of [
  ['an error answer', async () => { throw apiError(500) }],
  ['no answer', () => new Promise(() => {})],
]) {
  const api = fakeApi({ current })
  await mount(api)
  if (label === 'no answer') assert.match(text(), /확인하는 중/, 'waits first')
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 120)) })
  assert.doesNotMatch(text(), /확인하는 중/, `${label}: the check ends`)
  assert.match(text(), /실행 중인 실습이 있는지 확인하지 못했어요/, label)
  assert.ok(button('실습 시작'), `${label}: start stays possible`)
  assert.deepEqual(api.calls.go, [])
  await reset()
}
{
  let attempts = 0
  const api = fakeApi({ current: async () => { attempts++; if (attempts === 1) throw apiError(500); return { id: ID, labId: 'sample', expiresAt: Date.now() + 40 * MIN, path: '' } } })
  await mount(api)
  assert.ok(button('다시 확인'))
  await act(async () => button('다시 확인').click())
  await flush()
  assert.equal(attempts, 2)
  assert.deepEqual(api.calls.go, [`/ctf-lab/i/${ID}/`], '다시 확인 opens the lab it finds')
  await reset()
}
{
  const api = fakeApi({ current: async () => { throw apiError(404) } })
  await mount(api)
  assert.match(text(), /실습 환경을 찾을 수 없어요/, 'labs off')
  await reset()
}
{
  const api = fakeApi({ current: async () => ({ id: '../x', labId: 'sample', expiresAt: Date.now() + MIN, path: '' }) })
  await mount(api)
  assert.deepEqual(api.calls.go, [], 'a bad id never reaches an address')
  assert.match(text(), /확인하지 못했어요/)
  await reset()
}
{
  // A lab id the server sends must be valid too: no link, and the check counts as unanswered.
  const api = fakeApi({ current: async () => ({ id: ID, labId: '../x', expiresAt: Date.now() + MIN, path: '' }) })
  await mount(api)
  assert.equal(host.querySelector('a[href^="/study/ctf/"][href$="/lab"]'), null)
  assert.match(text(), /확인하지 못했어요/)
  await reset()
}
{
  // A running lab with no challenge of its id (the catalog has no title): named in text, never linked to a dead page.
  const api = fakeApi({ current: async () => ({ id: ID, labId: 'web-unlisted', expiresAt: Date.now() + MIN, path: '' }) })
  await mount(api)
  assert.match(text(), /다른 실습이 실행 중이에요/)
  assert.equal(host.querySelector('a[href^="/study/ctf/"][href$="/lab"]'), null)
  await reset()
}
{
  // The timeout aborts the request it gave up on.
  let seen
  const api = fakeApi({ current: (signal) => { seen = signal; return new Promise(() => {}) } })
  await mount(api)
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 120)) })
  assert.equal(seen?.aborted, true)
  assert.ok(button('다시 확인'))
  await reset()
}
{
  // A remembered run whose check fails for another reason: the error shows and the member can check again.
  saveRun(OWNER, 'sample', run())
  const api = fakeApi({ probe: async () => { throw apiError(500) } })
  await mount(api)
  assert.ok(button('다시 확인'))
  assert.ok(button('실습 시작'))
  assert.notEqual(localStorage.getItem(KEY), null, 'an unknown failure keeps the record')
  await reset()
}
{
  // An answer that arrives after the page is gone changes nothing.
  let answer
  saveRun(OWNER, 'sample', run())
  const api = fakeApi({ probe: async () => { throw apiError(404) }, current: () => new Promise((resolve) => { answer = resolve }) })
  await mount(api)
  await act(async () => root.render(null))
  const before = localStorage.getItem(KEY)
  answer({ id: ID, labId: 'sample', expiresAt: Date.now() + 40 * MIN, path: '' })
  await flush()
  assert.deepEqual(api.calls.go, [])
  assert.equal(localStorage.getItem(KEY), before)
  localStorage.clear()
}
{
  // 다시 확인 cannot race a start in flight.
  let finish
  const api = fakeApi({ current: async () => { throw apiError(500) }, start: () => new Promise((resolve) => { finish = resolve }) })
  await mount(api)
  await act(async () => button('실습 시작').click())
  assert.equal(button('다시 확인').disabled, true)
  await act(async () => finish({ id: ID, labId: 'sample', expiresAt: Date.now() + 60 * MIN, path: '' }))
  await flush()
  await reset()
}

console.log('ctf lab launch view tests passed')
