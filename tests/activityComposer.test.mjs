import './setupDom.mjs'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { act, createElement as h } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthContext } from '../src/contexts/useAuth.ts'
import { hasPendingWrites } from '../src/utils/pendingWrites.ts'

registerHooks({ load(url, context, nextLoad) {
  if (url.endsWith('.css')) return { format: 'module', source: '', shortCircuit: true }
  return nextLoad(url, context)
} })
const { default: ActivityComposer } = await import('../src/features/activityLog/ActivityComposer.tsx')

globalThis.IS_REACT_ACT_ENVIRONMENT = true
globalThis.MutationObserver = window.MutationObserver
globalThis.createImageBitmap = async () => { throw new Error('no pictures here') }

const flush = async () => {
  for (let i = 0; i < 5; i += 1) await act(async () => { await new Promise(setImmediate) })
}

test('a save holds the reload after a deploy back even between its requests', async () => {
  let answer
  // The album lookup is a read, so nothing else marks this moment as unfinished work.
  globalThis.fetch = async (url) => String(url).startsWith('/api/albums?')
    ? new Promise((resolve) => { answer = () => resolve(Response.json({ message: 'down' }, { status: 503 })) })
    : Response.json({ id: 40, title: '모임' })
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const client = new QueryClient()
  const item = { id: 40, kind: 'ACTIVITY', title: '모임', eventDate: '2026-11-20' }
  await act(async () => {
    root.render(h(QueryClientProvider, { client }, h(AuthContext.Provider, { value: { user: null } }, h(MemoryRouter, null,
      h(ActivityComposer, { item, categories: [], prependActivity() {}, mergeActivity() {}, onDone() {}, onCancel() {} })))))
  })
  const picker = host.querySelector('input[aria-label="사진"]')
  Object.defineProperty(picker, 'files', { configurable: true, value: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })] })
  await act(async () => { picker.dispatchEvent(new window.Event('change', { bubbles: true })) })
  await act(async () => { host.querySelector('form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })) })
  await flush()
  assert.equal(typeof answer, 'function', 'the text is saved and the photos are next')
  assert.equal(hasPendingWrites(), true)
  answer()
  await flush()
  assert.equal(hasPendingWrites(), false, 'a failed photo does not hold it back forever')
  await act(async () => root.unmount())
  client.clear() // or its five-minute cache timer keeps this process alive
})
