// The 명부 인증 tab lists signups through roster rows without an email; the 회장 approves or
// rejects each with one action (and a confirm dialog), and the row leaves the list. Signups still
// at the email-code step are listed apart and can only be cleared.
import './setupDom.mjs'
import assert from 'node:assert/strict'
import { act, createElement, Fragment } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const { default: AdminSignupApprovals } = await import('../src/pages/admin/AdminSignupApprovals.tsx')
const { ConfirmHost } = await import('../src/components/common/ConfirmDialog.tsx')

let waiting = [
  {
    id: 'a', studentId: '2026999991', name: '가상일', email: 'one@example.invalid', phone: '010-0000-1111',
    department: null, generation: '60', signupType: 'CURRENT', requestedAt: '2026-12-10T09:30:00', rosterPhone: '01000001111',
    awaitingApproval: true, expiresAt: '2027-01-09T09:30:00',
  },
  {
    id: 'a2', studentId: '2026999991', name: '가상일', email: 'squat@example.invalid', phone: '010-5555-5555',
    department: null, generation: '60', signupType: 'CURRENT', requestedAt: '2026-12-10T09:35:00', rosterPhone: '01000001111',
    awaitingApproval: true, expiresAt: '2027-01-09T09:35:00',
  },
  {
    id: 'b', studentId: 'G2015-7', name: '가상이', email: 'two@example.invalid', phone: '01000002222',
    department: null, generation: '49', signupType: 'GRADUATE', requestedAt: '2026-12-10T09:31:00', rosterPhone: '01099999999',
    awaitingApproval: true, expiresAt: '2027-01-09T09:31:00',
  },
  {
    id: 'c', studentId: '2026999993', name: '가상삼', email: 'three@example.invalid', phone: null,
    department: null, generation: '60', signupType: 'CURRENT', requestedAt: '2026-12-10T09:40:00', rosterPhone: null,
    awaitingApproval: false, expiresAt: '2026-12-10T10:40:00',
  },
]
const requests = []
globalThis.fetch = async (url, init = {}) => {
  const path = String(url)
  const method = init.method || 'GET'
  if (path === '/api/admin/pending-signups' && method === 'GET') return Response.json(waiting)
  const match = /^\/api\/admin\/pending-signups\/([^/]+)(\/approve)?$/.exec(path)
  if (match) {
    requests.push(`${method} ${path}`)
    const decided = waiting.find((row) => row.id === match[1])
    waiting = waiting.filter((row) => row.id !== match[1] && !(match[2] && row.studentId === decided?.studentId))
    return new Response(null, { status: 204 })
  }
  throw new Error(`Unexpected request: ${method} ${path}`)
}

const container = document.createElement('div')
document.body.appendChild(container)
const root = createRoot(container)
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
const flush = async () => {
  for (let turn = 0; turn < 5; turn += 1) {
    await act(async () => { await new Promise((resolve) => setImmediate(resolve)) })
  }
}
const rowFor = (id) => container.querySelector(`[data-pending-signup="${id}"]`)
const buttonIn = (scope, label) => [...scope.querySelectorAll('button')].find((button) => button.textContent.trim() === label)
const dialog = () => document.querySelector('[role="dialog"]')

await act(async () => {
  root.render(createElement(QueryClientProvider, { client },
    createElement(Fragment, null, createElement(AdminSignupApprovals), createElement(ConfirmHost))))
})
await flush()

assert.match(container.textContent, /가입 확인 대기\s*3건/)
assert.match(rowFor('a2').textContent, /같은 학번 신청 2건 중 하나.*squat@example\.invalid/s, 'applicants for one 학번 are marked side by side')
assert.match(container.textContent, /이메일 인증 중\s*1건/)
assert.match(container.textContent, /이메일을 명부에 넣어 두면.*승인 없이.*바로 가입/s, 'the section tells the 회장 how to skip approval')
assert.match(rowFor('c').textContent, /가상삼.*three@example\.invalid.*2026-12-10 10:40 사라짐/s)
assert.equal(buttonIn(rowFor('c'), '승인'), undefined, 'a signup still at the email step cannot be approved')
assert.match(rowFor('a').textContent, /가상일.*2026999991.*one@example\.invalid.*명부와 같음/s)
assert.match(rowFor('b').textContent, /가상이.*2015 \(졸업생\).*명부 01099999999/s, 'a different roster phone is shown for comparison')

// Cancelling the dialog sends nothing.
await act(async () => { buttonIn(rowFor('a'), '승인').click() })
await flush()
assert.match(dialog().textContent, /동방 비밀번호/, 'the approve dialog says what approval unlocks')
assert.match(dialog().textContent, /다른 신청 1건은 거절됩니다/, 'the approve dialog says the other applicant is rejected')
await act(async () => { buttonIn(dialog(), '취소').click() })
await flush()
assert.deepEqual(requests, [])

await act(async () => { buttonIn(rowFor('a'), '승인').click() })
await flush()
await act(async () => { buttonIn(dialog(), '승인').click() })
await flush()
assert.deepEqual(requests, ['POST /api/admin/pending-signups/a/approve'])
assert.equal(rowFor('a'), null, 'an approved signup leaves the list')
assert.equal(rowFor('a2'), null, 'the other applicant for the same 학번 leaves with it')

await act(async () => { buttonIn(rowFor('b'), '거절').click() })
await flush()
assert.match(dialog().textContent, /다시 가입할 수 있게 됩니다/, 'the reject dialog says the roster row is freed')
await act(async () => { buttonIn(dialog(), '거절').click() })
await flush()
assert.deepEqual(requests, ['POST /api/admin/pending-signups/a/approve', 'DELETE /api/admin/pending-signups/b'])

await act(async () => { buttonIn(rowFor('c'), '지우기').click() })
await flush()
assert.match(dialog().textContent, /바로 다시 가입할 수 있게 됩니다/, 'the clear dialog says the 학번 is freed')
await act(async () => { buttonIn(dialog(), '지우기').click() })
await flush()
assert.deepEqual(requests.at(-1), 'DELETE /api/admin/pending-signups/c')
assert.equal(container.querySelector('section'), null, 'the panel disappears when nothing is left')

await act(async () => { root.unmount() })
container.remove()
client.clear()
console.log('admin signup approvals contract passed')
