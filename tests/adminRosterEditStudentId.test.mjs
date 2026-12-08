import './setupDom.mjs'
import assert from 'node:assert/strict'
import * as nodeModule from 'node:module'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
// The error toast arms an auto-dismiss timer; do not let it keep the process alive.
const realSetTimeout = globalThis.setTimeout
globalThis.setTimeout = (...args) => {
  const timer = realSetTimeout(...args)
  timer.unref?.()
  return timer
}
nodeModule.registerHooks({
  resolve(specifier, context, nextResolve) {
    return specifier.endsWith('.css')
      ? { url: 'data:text/javascript,export {}', shortCircuit: true }
      : nextResolve(specifier, context)
  },
})
const { default: AdminRoster } = await import('../src/pages/admin/AdminRoster.tsx')

const roster = [
  { id: 21, name: 'Fictional Current', studentId: '2026999901', email: '', phone: '' },
  { id: 22, name: 'Fictional Legacy', studentId: '202699990', email: '', phone: '' },
]
const patches = []
globalThis.fetch = async (url, init = {}) => {
  const path = String(url)
  if (path === '/api/admin/members') return Response.json([])
  if (path === '/api/admin/eligible-members') return Response.json(roster)
  const match = path.match(/^\/api\/admin\/eligible-members\/(\d+)$/)
  if (match && init.method === 'PATCH') {
    patches.push({ id: Number(match[1]), body: JSON.parse(init.body) })
    return new Response(null, { status: 204 })
  }
  throw new Error(`Unexpected request: ${init.method || 'GET'} ${path}`)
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
const button = (scope, label) => [...scope.querySelectorAll('button')].find((item) => item.textContent.trim() === label)
const rowOf = (name) => [...container.querySelectorAll('tbody tr')].find((row) => row.textContent.includes(name))
const studentIdInput = () => container.querySelector('.coms-roster-edit input')
async function click(element) {
  assert.ok(element, 'element to click exists')
  await act(async () => { element.click() })
  await flush()
}
async function type(input, value) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, value)
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
}

await act(async () => { root.render(createElement(QueryClientProvider, { client }, createElement(AdminRoster))) })
await flush()

// A 9-digit 학번 typed over a valid one is refused before anything is sent.
await click(button(rowOf('Fictional Current'), '편집'))
await type(studentIdInput(), '202699990')
await click(button(container, '저장'))
assert.deepEqual(patches, [], 'a 9-digit student id is not sent')

await type(studentIdInput(), '2026999902')
await click(button(container, '저장'))
assert.equal(patches.length, 1, 'a 10-digit student id is sent')
assert.equal(patches[0].body.studentId, '2026999902')

// A legacy identifier that is left as it is does not block editing the other fields.
await click(button(rowOf('Fictional Legacy'), '편집'))
await click(button(container, '저장'))
assert.equal(patches.length, 2, 'an unchanged legacy identifier still saves')
assert.equal(patches[1].body.studentId, '202699990')

await act(async () => { root.unmount() })
container.remove()
client.clear()
console.log('admin roster edit student id contract passed')
