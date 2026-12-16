import './setupDom.mjs'

import assert from 'node:assert/strict'
import { mock } from 'node:test'
import { act, createElement as h } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import CtfLabPanel from '../src/pages/ctf/CtfLabPanel.tsx'
import { loadRun, saveRun } from '../src/pages/ctf/ctfLabs.ts'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
globalThis.localStorage = window.localStorage
// Only the clock and the 1 s interval are faked; promises and the mount timeout stay real.
mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1_000_000 })

const ID = '0123456789abcdef'
const ID2 = 'fedcba9876543210'
const MIN = 60_000
const host = document.createElement('div')
document.body.append(host)
const root = createRoot(host)

const apiError = (status, extra = {}) => Object.assign(new Error(`HTTP ${status}`), { status }, extra)
const text = () => host.textContent.replace(/\s+/g, ' ')
const button = (name) => [...host.querySelectorAll('button')].find((item) => item.textContent.replace(/\s+/g, ' ').includes(name))
const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)) })
async function mount(api) {
  await act(async () => { root.render(h(MemoryRouter, null, h(CtfLabPanel, { labId: 'sample', owner: '2024000001', challengeRef: 7, api }))) })
  await flush()
}
const realNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
async function reset() {
  await act(async () => root.render(null))
  localStorage.clear()
  // A test that faked the clipboard must not leak it into the next one.
  if (realNavigator) Object.defineProperty(globalThis, 'navigator', realNavigator)
  else delete globalThis.navigator
}
const tick = (ms) => act(async () => { mock.timers.tick(ms) })
function fakeApi(overrides = {}) {
  const calls = { start: 0, stop: 0, probe: [] }
  return {
    calls,
    start: async () => { calls.start++; return { id: ID, labId: 'sample', expiresAt: Date.now() + 60 * MIN, path: `/ctf-lab/i/${ID}/` } },
    stop: async () => { calls.stop++ },
    probe: async (id) => { calls.probe.push(id) },
    ...overrides,
  }
}

// --- idle: a start button, nothing else
{
  await mount(fakeApi())
  assert.ok(host.querySelector('section.ctf-lab'))
  assert.equal(host.querySelector('.ctf-lab-address'), null)
  assert.match(host.querySelector('.ctf-lab-chip').textContent, /꺼져 있음/)
  assert.ok(button('실습 시작'))
  assert.equal(host.querySelector('.ctf-lab-chip svg') !== null, true, 'state has an icon, not only text')
  await reset()
}

// --- starting, then running with its stable address
{
  let release
  const api = fakeApi({ start: () => new Promise((resolve) => { release = () => resolve({ id: ID, labId: 'sample', expiresAt: Date.now() + 60 * MIN, path: `/ctf-lab/i/${ID}/` }) }) })
  await mount(api)
  await act(async () => button('실습 시작').click())
  assert.match(host.querySelector('.ctf-lab-chip').textContent, /시작하는 중/)
  assert.equal(button('시작하는 중').disabled, true, 'a second click cannot start twice')
  assert.equal(host.querySelector('.ctf-lab-address'), null)
  await act(async () => { release(); await new Promise((resolve) => setTimeout(resolve, 5)) })
  assert.equal(host.querySelector('iframe'), null, 'the lab is opened by address, never embedded')
  const address = host.querySelector('.ctf-lab-address input')
  assert.equal(address.value, `${window.location.origin}/study/ctf/7/lab`, 'the stable address, as selectable text')
  assert.equal(address.readOnly, true)
  assert.equal(host.querySelector(`label[for="${address.id}"]`)?.textContent, '실습 주소')
  const open = [...host.querySelectorAll('a')].find((link) => link.textContent.includes('새 탭에서 열기'))
  assert.equal(open.getAttribute('href'), address.value)
  assert.equal(open.getAttribute('target'), '_blank')
  assert.match(open.getAttribute('rel'), /noopener/)
  assert.ok(open.classList.contains('ui-btn--primary'), 'opening is the main action')
  assert.match(host.querySelector('.ctf-lab-chip').textContent, /실행 중/)
  assert.deepEqual([...host.querySelectorAll('[role="timer"]')].map((el) => el.textContent), ['60:00', '15:00'], 'both limits shown')
  assert.ok(button('다시 시작') && button('중지'))
  assert.equal(localStorage.length, 1, 'the run is remembered for a reload')
  await tick(1000)
  await tick(1000)
  assert.deepEqual([...host.querySelectorAll('[role="timer"]')].map((el) => el.textContent), ['59:58', '14:58'], 'the clocks count down')
  await reset()
}

// --- copy: the clipboard gets the stable address, and a live region says so
{
  const copied = []
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: { writeText: async (value) => { copied.push(value) } } } })
  await mount(fakeApi())
  await act(async () => button('실습 시작').click())
  const live = host.querySelector('.ctf-lab-copied')
  assert.equal(live.getAttribute('role'), 'status')
  assert.equal(live.textContent, '', 'nothing announced before a copy')
  await act(async () => button('주소 복사').click())
  assert.deepEqual(copied, [`${window.location.origin}/study/ctf/7/lab`])
  assert.match(live.textContent, /주소를 복사했어요/)
  assert.ok(live.querySelector('svg'), 'confirmation has an icon, not only words')
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: { writeText: async () => { throw new Error('denied') } } } })
  await act(async () => button('주소 복사').click())
  assert.match(live.textContent, /복사하지 못했어요/)
  // a second click replaces the message node, so a screen reader announces it again
  const before = live.firstElementChild
  await act(async () => button('주소 복사').click())
  assert.notEqual(live.firstElementChild, before)
  // restarting clears it
  await act(async () => button('다시 시작').click())
  await flush()
  assert.equal(host.querySelector('.ctf-lab-copied').textContent, '')
  await reset()
}

// --- another tab starts and stops the lab (its own address page): this panel follows without a reload
{
  const api = fakeApi()
  await mount(api)
  assert.ok(button('실습 시작'))
  const announce = (key) => act(async () => { window.dispatchEvent(new window.StorageEvent('storage', { key })); await new Promise((resolve) => setTimeout(resolve, 5)) })
  // an unrelated key is ignored
  saveRun('2024000001', 'sample', { id: ID, expiresAt: Date.now() + 30 * MIN, activityAt: Date.now() })
  await announce('something-else')
  assert.deepEqual(api.calls.probe, [], 'other keys are not this lab')
  assert.ok(button('실습 시작'))
  // this lab's key: the record is checked with the server, then shown as running
  const KEY = 'coms-ctf-lab:v1:2024000001:sample'
  const written = localStorage.getItem(KEY)
  await announce(KEY)
  assert.deepEqual(api.calls.probe, [ID])
  assert.match(host.querySelector('.ctf-lab-chip').textContent, /실행 중/)
  assert.ok(host.querySelector('.ctf-lab-address'))
  assert.equal(localStorage.getItem(KEY), written, 'following another tab never writes the record back')
  // the same instance again (the other tab refreshed its times): adopted, nothing asked, nothing written
  const refreshed = JSON.stringify({ id: ID, expiresAt: Date.now() + 30 * MIN, activityAt: Date.now() - 5000 })
  localStorage.setItem(KEY, refreshed)
  await announce(KEY)
  assert.deepEqual(api.calls.probe, [ID], 'the same id makes no probe')
  assert.equal(localStorage.getItem(KEY), refreshed, 'and no write')
  // a different instance: one probe, no write
  const replaced = JSON.stringify({ id: ID2, expiresAt: Date.now() + 30 * MIN, activityAt: Date.now() - 7000 })
  localStorage.setItem(KEY, replaced)
  await announce(KEY)
  assert.deepEqual(api.calls.probe, [ID, ID2], 'a new id makes exactly one probe')
  assert.equal(localStorage.getItem(KEY), replaced, 'and no write')
  // the other tab is gone for good: a probe that fails does not delete the record from here either
  api.probe = async (id) => { api.calls.probe.push(id); throw apiError(404) }
  const gone = JSON.stringify({ id: ID, expiresAt: Date.now() + 30 * MIN, activityAt: Date.now() - 9000 })
  localStorage.setItem(KEY, gone)
  await announce(KEY)
  assert.equal(localStorage.getItem(KEY), gone, 'an ended answer is not written back either')
  api.probe = async (id) => { api.calls.probe.push(id) }
  // the other tab stops it (the record is removed)
  saveRun('2024000001', 'sample', null)
  await announce('coms-ctf-lab:v1:2024000001:sample')
  assert.match(host.querySelector('.ctf-lab-chip').textContent, /꺼져 있음/)
  assert.equal(host.querySelector('.ctf-lab-address'), null)
  assert.ok(button('실습 시작'))
  // localStorage.clear() / logout elsewhere reports a null key
  saveRun('2024000001', 'sample', { id: ID2, expiresAt: Date.now() + 30 * MIN, activityAt: Date.now() })
  await announce('coms-ctf-lab:v1:2024000001:sample')
  assert.ok(host.querySelector('.ctf-lab-address'))
  localStorage.clear()
  await announce(null)
  assert.ok(button('실습 시작'), 'a cleared store resets the panel')
  await reset()
}

// --- this tab's own start in flight: storage events are ignored completely
{
  let release
  const api = fakeApi({ start: () => new Promise((resolve) => { release = () => resolve({ id: ID, labId: 'sample', expiresAt: Date.now() + 60 * MIN, path: '' }) }) })
  await mount(api)
  await act(async () => button('실습 시작').click())
  saveRun('2024000001', 'sample', { id: ID2, expiresAt: Date.now() + 30 * MIN, activityAt: Date.now() })
  await act(async () => { window.dispatchEvent(new window.StorageEvent('storage', { key: 'coms-ctf-lab:v1:2024000001:sample' })); await new Promise((resolve) => setTimeout(resolve, 5)) })
  assert.deepEqual(api.calls.probe, [], 'no probe while starting')
  assert.match(host.querySelector('.ctf-lab-chip').textContent, /시작하는 중/, 'the start is not clobbered')
  await act(async () => { release(); await new Promise((resolve) => setTimeout(resolve, 5)) })
  assert.match(host.querySelector('.ctf-lab-chip').textContent, /실행 중/)
  await reset()
}

// --- the server answer's own path is never trusted for the frame address
{
  const api = fakeApi({ start: async () => ({ id: '../../evil', labId: 'sample', expiresAt: Date.now() + 60 * MIN, path: 'https://evil.example/' }) })
  await mount(api)
  await act(async () => button('실습 시작').click())
  await flush()
  assert.equal(host.querySelector('.ctf-lab-address'), null)
  assert.ok(host.querySelector('[role="alert"]'))
  await reset()
}

// --- idle limit reaches zero: the server is asked; alive keeps it, gone ends it
{
  const api = fakeApi()
  await mount(api)
  await act(async () => button('실습 시작').click())
  await tick(15 * MIN - 1000)
  assert.equal(api.calls.probe.length, 0)
  await tick(1000)
  await flush()
  assert.deepEqual(api.calls.probe, [ID], 'idle zero refreshes state from the server')
  assert.ok(host.querySelector('.ctf-lab-address'), 'server says alive: still running')
  assert.equal(host.querySelectorAll('[role="timer"]')[1]?.textContent, '15:00', 'idle estimate restarts after a successful check')
  api.probe = async () => { throw apiError(401) }
  await tick(15 * MIN)
  await flush()
  assert.equal(host.querySelector('.ctf-lab-address'), null)
  assert.match(host.querySelector('.ctf-lab-chip').textContent, /끝남/)
  assert.match(text(), /15분 동안 쓰지 않아/)
  assert.ok(button('다시 시작하기'))
  await reset()
}

// --- a probe the server cannot answer (5xx, network) never ends the lab; a clock ahead of the server's is not asked every second
{
  const api = fakeApi()
  await mount(api)
  await act(async () => button('실습 시작').click())
  api.probe = async (id) => { api.calls.probe.push(id); throw apiError(503) }
  await tick(15 * MIN)
  await flush()
  assert.equal(api.calls.probe.length, 1)
  assert.ok(host.querySelector('.ctf-lab-address'), 'a 503 keeps the frame')
  assert.equal(localStorage.length, 1, 'and the saved run')
  assert.match(host.querySelector('[role="alert"]').textContent, /연결하지 못했어요/)
  await tick(9000)
  assert.equal(api.calls.probe.length, 1, 'retries wait out the backoff')
  await tick(2000)
  await flush()
  assert.equal(api.calls.probe.length, 2, 'then asks again')
  assert.ok(host.querySelector('.ctf-lab-address'))
  for (const status of [500, 502]) {
    api.probe = async () => { throw apiError(status) }
    await tick(11_000)
    await flush()
    assert.ok(host.querySelector('.ctf-lab-address'), `${status} keeps the frame`)
  }
  await reset()
}
{
  // Clock ahead of the server: past the end, the server still says 204.
  const api = fakeApi({ start: async () => ({ id: ID, labId: 'sample', expiresAt: Date.now() + 2000, path: '' }) })
  await mount(api)
  await act(async () => button('실습 시작').click())
  await tick(2000)
  await flush()
  assert.equal(api.calls.probe.length, 1)
  for (let i = 0; i < 4; i++) await tick(1000)
  assert.equal(api.calls.probe.length, 1, 'no new probe within 5 s of the last answer')
  await tick(2000)
  await flush()
  assert.equal(api.calls.probe.length, 2, 'asks again after the pause')
  assert.ok(host.querySelector('.ctf-lab-address'))
  await reset()
}

// --- lifetime reaches zero
{
  const api = fakeApi({ start: async () => ({ id: ID, labId: 'sample', expiresAt: Date.now() + 3000, path: '' }) })
  await mount(api)
  await act(async () => button('실습 시작').click())
  api.probe = async (id) => { api.calls.probe.push(id); throw apiError(401) }
  await tick(3000)
  await flush()
  assert.equal(api.calls.probe.length, 1)
  assert.equal(host.querySelector('.ctf-lab-address'), null)
  assert.match(text(), /60분 사용 시간이 다 되어/)
  assert.equal(localStorage.length, 0, 'an ended run is forgotten')
  await reset()
}

// --- urgent clock: icon and words, not only colour
{
  const api = fakeApi({ start: async () => ({ id: ID, labId: 'sample', expiresAt: Date.now() + 4 * MIN, path: '' }) })
  await mount(api)
  await act(async () => button('실습 시작').click())
  const urgent = host.querySelector('.ctf-lab-urgent')
  assert.ok(urgent?.querySelector('svg'))
  assert.match(urgent.textContent, /곧 꺼져요/)
  await reset()
}

// --- stop, then restart
{
  const api = fakeApi()
  await mount(api)
  await act(async () => button('실습 시작').click())
  await act(async () => button('중지').click())
  await flush()
  assert.equal(api.calls.stop, 1)
  assert.equal(host.querySelector('.ctf-lab-address'), null)
  assert.match(text(), /실습 환경을 껐어요/)
  await act(async () => button('다시 시작하기').click())
  await flush()
  assert.equal(api.calls.start, 2)
  assert.ok(host.querySelector('.ctf-lab-address'))
  // restart while running: the new start replaces the old instance
  api.start = async () => { api.calls.start++; return { id: ID2, labId: 'sample', expiresAt: Date.now() + 60 * MIN, path: '' } }
  await act(async () => button('다시 시작').click())
  await flush()
  assert.equal(loadRun('2024000001', 'sample').id, ID2)
  // a refused restart keeps the running lab and says why
  api.start = async () => { throw apiError(503) }
  await act(async () => button('다시 시작').click())
  await flush()
  assert.equal(loadRun('2024000001', 'sample').id, ID2, 'the running lab survives a refused restart')
  assert.ok(host.querySelector('.ctf-lab-address'))
  assert.match(host.querySelector('[role="alert"]').textContent, /자리가 모두 찼어요/)
  // a stop that fails on the network keeps the lab
  api.stop = async () => { throw Object.assign(new Error('x'), { isNetworkError: true }) }
  await act(async () => button('중지').click())
  await flush()
  assert.ok(host.querySelector('.ctf-lab-address'))
  assert.match(host.querySelector('[role="alert"]').textContent, /연결하지 못했어요/)
  // a 404 on stop means it is already gone
  api.stop = async () => { throw apiError(404) }
  await act(async () => button('중지').click())
  await flush()
  assert.equal(host.querySelector('.ctf-lab-address'), null)
  assert.equal(host.querySelector('[role="alert"]'), null)
  await reset()
}

// --- each start error: message, next action, role=alert, icon
const errorCases = [
  [apiError(401), /로그인이 필요해요/, (alert) => assert.equal(alert.querySelector('a')?.getAttribute('href'), '/login')],
  [apiError(403), /준회원 이상만/, (alert) => assert.match(alert.textContent, /운영진에게 문의/)],
  [apiError(429, { retryAfterSec: 150 }), /시작 횟수를 모두 썼어요/, (alert) => {
    assert.match(alert.textContent, /약 3분 뒤에 다시 시도/)
    assert.equal(button('실습 시작').disabled, true, 'start waits for the retry time')
  }],
  [apiError(429), /시작 횟수를 모두 썼어요/, (alert) => assert.doesNotMatch(alert.textContent, /뒤에 다시 시도할 수 있어요/)],
  [apiError(503), /자리가 모두 찼어요/, (alert) => assert.match(alert.textContent, /잠시 뒤에 다시 시도/)],
  [Object.assign(new Error('offline'), { isNetworkError: true }), /서버에 연결하지 못했어요/, (alert) => assert.match(alert.textContent, /네트워크 상태/)],
  [apiError(500), /시작하지 못했어요/, () => {}],
]
for (const [failure, title, extra] of errorCases) {
  await mount(fakeApi({ start: async () => { throw failure } }))
  await act(async () => button('실습 시작').click())
  await flush()
  const alert = host.querySelector('[role="alert"]')
  assert.ok(alert, `${failure.message} shows an alert`)
  assert.match(alert.textContent, title)
  assert.ok(alert.querySelector('svg'), 'the error has an icon')
  assert.equal(host.querySelector('.ctf-lab-address'), null)
  extra(alert)
  assert.ok(host.querySelector('section.ctf-lab'), 'a failed start leaves the panel to try again')
  await reset()
}

// --- retry countdown re-enables the button
{
  await mount(fakeApi({ start: async () => { throw apiError(429, { retryAfterSec: 3 }) } }))
  await act(async () => button('실습 시작').click())
  await flush()
  assert.equal(button('실습 시작').disabled, true)
  await tick(3000)
  await tick(1000)
  assert.equal(button('실습 시작').disabled, false)
  await reset()
}

// --- 404 on start (the flag was switched off mid-session): the panel gives way to a quiet note
{
  const api = fakeApi({ start: async () => { throw apiError(404) } })
  await mount(api)
  await act(async () => button('실습 시작').click())
  await flush()
  assert.equal(host.querySelector('section.ctf-lab'), null, 'panel hidden entirely')
  assert.equal(host.querySelector('button'), null)
  assert.equal(host.querySelector('.ctf-lab-address'), null)
  assert.equal(host.querySelector('[role="alert"]'), null, 'not an error')
  const note = host.querySelector('.ctf-lab-off')
  assert.match(note.textContent, /실습 준비 중/)
  assert.ok(note.querySelector('svg'))
  await reset()
}

// --- reload: the remembered run is checked with the server before it is shown
{
  saveRun('2024000001', 'sample', { id: ID, expiresAt: Date.now() + 30 * MIN, activityAt: Date.now() })
  const api = fakeApi()
  await mount(api)
  await flush()
  assert.deepEqual(api.calls.probe, [ID])
  assert.ok(host.querySelector('.ctf-lab-address'), 'a still-running lab is shown again')
  await reset()

  saveRun('2024000001', 'sample', { id: ID, expiresAt: Date.now() + 30 * MIN, activityAt: Date.now() })
  const gone = fakeApi({ probe: async () => { throw apiError(404) } })
  await mount(gone)
  await flush()
  assert.equal(host.querySelector('.ctf-lab-address'), null)
  assert.ok(button('다시 시작하기'))
  await reset()

  saveRun('other-member', 'sample', { id: ID, expiresAt: Date.now() + 30 * MIN, activityAt: Date.now() })
  const stranger = fakeApi()
  await mount(stranger)
  assert.equal(stranger.calls.probe.length, 0, "another member's remembered run is not touched")
  assert.ok(button('실습 시작'))
  await reset()
}

await act(async () => root.unmount())
host.remove()
mock.timers.reset()
console.log('ctf lab panel tests passed')
