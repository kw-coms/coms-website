import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pwaOptions } from '../vite.config.js'

const SITE = 'https://coms.kw.ac.kr'
const PAPER = 'coms-rolling-paper-known', PARTY = 'coms-party-known'
let workers = 0

// Installs and activates the worker over a build whose page loads `oldScript`; returns the tabs it opened again.
async function takeOver({ oldScript, hadWorker = true, marked = [], emptied = false, halfInstalled = false }) {
  const listeners = {}
  const reopened = []
  const tabs = ['/snowdrop/', '/snowdrop', '/snowdrops', '/', '/faq', '/party/', '/party/#1234', '/partys'].map((path) => ({
    url: SITE + path,
    navigate: async (url) => { reopened.push(url.slice(SITE.length)) },
  }))
  const files = emptied ? {} : {
    '/index.html?__WB_REVISION__=1': '<script src="/assets/index-1.js"></script>',
    '/push-listener.js?__WB_REVISION__=1': '/snowdrop/ in a script the page does not load',
    '/assets/index-1.js': oldScript,
    ...(halfInstalled && {
      '/index.html?__WB_REVISION__=2': '<script src="/assets/index-2.js"></script>',
      '/assets/index-2.js': 'menu("/snowdrop/")',
    }),
  }
  const cache = {
    keys: async () => Object.keys(files).map((path) => ({ url: SITE + path })),
    match: async (request) => ({ text: async () => files[request.url.slice(SITE.length)] }),
  }
  const names = new Set(['coms-lazy-chunks', `workbox-precache-v2-${SITE}/`, ...marked])
  const caches = {
    has: async (name) => names.has(name),
    keys: async () => [...names],
    open: async (name) => { names.add(name); return cache },
  }
  const self = {
    addEventListener: (type, handler) => { listeners[type] = handler },
    registration: { active: hadWorker ? {} : null },
    clients: { claim: async () => {}, matchAll: async () => tabs },
  }
  // A new query is a new module, so every worker starts with its own state.
  Object.assign(globalThis, { self, caches })
  await import(`../public/rolling-paper-recovery.js?worker=${workers++}`)
  for (const type of ['install', 'activate']) {
    let pending
    listeners[type]({ waitUntil: (promise) => { pending = promise } })
    await pending
  }
  for (const mark of [PAPER, PARTY]) assert.ok(names.has(mark), `the next deploy can tell that this worker knows the app (${mark})`)
  return reopened
}

test('replacing a worker from before the rolling paper opens only the /snowdrop/ tabs again', async () => {
  assert.deepEqual(await takeOver({ oldScript: 'menu("/faq/party/")' }), ['/snowdrop/', '/snowdrop'])
  assert.deepEqual(await takeOver({ oldScript: 'menu("/faq")', marked: [PARTY], halfInstalled: true }), ['/snowdrop/', '/snowdrop'])
})

test('replacing a worker from before the party games opens only the /party/ tabs again, an invitation at a new address', async () => {
  // The very same address with a #1234 would only scroll the "page not found" that is there.
  assert.deepEqual(await takeOver({ oldScript: 'menu("/snowdrop/")' }), ['/party/', '/party/?again=1#1234'])
  assert.deepEqual(await takeOver({ oldScript: 'menu("/faq")', marked: [PAPER] }), ['/party/', '/party/?again=1#1234'])
})

test('a worker from before both opens the tabs of both', async () => {
  assert.deepEqual(await takeOver({ oldScript: 'menu("/faq")' }), ['/snowdrop/', '/snowdrop', '/party/', '/party/?again=1#1234'])
})

test('a letter being written or a game being played is never reloaded', async () => {
  assert.deepEqual(await takeOver({ oldScript: 'menu("/snowdrop/", "/party/")' }), [], 'the replaced build knew both')
  assert.deepEqual(await takeOver({ oldScript: 'menu("/faq")', marked: [PAPER, PARTY] }), [], 'a later build that no longer mentions them')
  assert.deepEqual(await takeOver({ emptied: true }), [], 'nothing left to judge by')
})

test('a first visit reloads nothing', async () => {
  assert.deepEqual(await takeOver({ oldScript: '', hadWorker: false }), [])
})

test('the site worker loads the recovery', () => {
  assert.ok(pwaOptions.workbox.importScripts.includes('/rolling-paper-recovery.js'))
})
