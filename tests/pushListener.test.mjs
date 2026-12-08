import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'

const SOURCE = readFileSync(new URL('../public/push-listener.js', import.meta.url), 'utf8')
const ORIGIN = 'https://coms.kw.ac.kr'

function loadWorker({ clients = [] } = {}) {
  const listeners = {}
  const shown = []
  const opened = []
  const focused = []
  const navigated = []
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type, handler) => { listeners[type] = handler },
    registration: { showNotification: async (title, options) => { shown.push({ title, options }) } },
    clients: {
      matchAll: async () => clients.map((url) => ({
        url,
        focus: async () => { focused.push(url) },
        navigate: async (target) => { navigated.push(target) },
      })),
      openWindow: async (url) => { opened.push(url) },
    },
  }
  vm.runInNewContext(SOURCE, { self, URL, console })
  return { listeners, shown, opened, focused, navigated }
}

async function push(worker, data) {
  let pending
  worker.listeners.push({ data, waitUntil: (promise) => { pending = promise } })
  await pending
}

async function click(worker, url) {
  let pending
  worker.listeners.notificationclick({ notification: { close() {}, data: { url } }, waitUntil: (promise) => { pending = promise } })
  await pending
}

const json = (value) => ({ json: () => value, text: () => JSON.stringify(value) })

test('a payload url that could leave the origin shows the notification pointing home', async () => {
  for (const url of ['//evil.example/x', 'https://evil.example/x', 'javascript:alert(1)', '/\\evil.example']) {
    const worker = loadWorker()
    await push(worker, json({ title: 't', url }))
    assert.equal(worker.shown[0].options.data.url, `${ORIGIN}/`, url)
  }
})

test('a same-origin path becomes a fully resolved absolute url', async () => {
  const worker = loadWorker()
  await push(worker, json({ title: 't', url: '/community/9?x=1#c' }))

  assert.equal(worker.shown[0].options.data.url, `${ORIGIN}/community/9?x=1#c`)
})

test('a payload that parses to null still shows a notification', async () => {
  const worker = loadWorker()
  await push(worker, json(null))

  assert.equal(worker.shown.length, 1)
  assert.equal(worker.shown[0].title, "COM's 알림")
})

test('icons are always the local assets, whatever the payload says', async () => {
  const worker = loadWorker()
  await push(worker, json({ title: 't', icon: 'https://evil.example/i.png', badge: 'https://evil.example/b.png' }))

  assert.equal(worker.shown[0].options.icon, '/icon-192.png')
  assert.equal(worker.shown[0].options.badge, '/icon-192.png')
})

test('clicking focuses the tab already on that page', async () => {
  const worker = loadWorker({ clients: [`${ORIGIN}/other`, `${ORIGIN}/community/9`] })
  await click(worker, `${ORIGIN}/community/9`)

  assert.deepEqual(worker.focused, [`${ORIGIN}/community/9`])
  assert.deepEqual(worker.opened, [])
  assert.deepEqual(worker.navigated, [])
})

test('with no tab on that page a new window opens and no other tab is navigated away', async () => {
  const worker = loadWorker({ clients: [`${ORIGIN}/write`] })
  await click(worker, `${ORIGIN}/community/9`)

  assert.deepEqual(worker.opened, [`${ORIGIN}/community/9`])
  assert.deepEqual(worker.navigated, [])
  assert.deepEqual(worker.focused, [])
})

test('a stored url that is not same-origin opens the home page', async () => {
  const worker = loadWorker()
  await click(worker, '//evil.example/x')

  assert.deepEqual(worker.opened, [`${ORIGIN}/`])
})
