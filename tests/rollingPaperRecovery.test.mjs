import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'
import { pwaOptions } from '../vite.config.js'

const SOURCE = readFileSync(new URL('../public/rolling-paper-recovery.js', import.meta.url), 'utf8')
const SITE = 'https://coms.kw.ac.kr'

// Installs and activates the worker over a build whose page loads `oldScript`; returns the tabs it opened again.
async function takeOver({ oldScript, hadWorker = true, marked = false, emptied = false, halfInstalled = false }) {
  const listeners = {}
  const reopened = []
  const tabs = ['/snowdrop/', '/snowdrop', '/snowdrops', '/', '/faq'].map((path) => ({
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
  const names = new Set(['coms-lazy-chunks', `workbox-precache-v2-${SITE}/`, ...(marked ? ['coms-rolling-paper-known'] : [])])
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
  vm.runInNewContext(SOURCE, { self, caches, URL })
  for (const type of ['install', 'activate']) {
    let pending
    listeners[type]({ waitUntil: (promise) => { pending = promise } })
    await pending
  }
  assert.ok(names.has('coms-rolling-paper-known'), 'the next deploy can tell that this worker knows the rolling paper')
  return reopened
}

test('replacing a worker from before the rolling paper opens only the /snowdrop/ tabs again', async () => {
  assert.deepEqual(await takeOver({ oldScript: 'menu("/faq")' }), ['/snowdrop/', '/snowdrop'])
  assert.deepEqual(await takeOver({ oldScript: 'menu("/faq")', halfInstalled: true }), ['/snowdrop/', '/snowdrop'])
})

test('a letter being written is never reloaded', async () => {
  assert.deepEqual(await takeOver({ oldScript: 'menu("/snowdrop/")' }), [], 'the replaced build knew the rolling paper')
  assert.deepEqual(await takeOver({ oldScript: 'menu("/faq")', marked: true }), [], 'a later build that no longer mentions it')
  assert.deepEqual(await takeOver({ emptied: true }), [], 'nothing left to judge by')
})

test('a first visit reloads nothing', async () => {
  assert.deepEqual(await takeOver({ oldScript: '', hadWorker: false }), [])
})

test('the site worker loads the recovery', () => {
  assert.ok(pwaOptions.workbox.importScripts.includes('/rolling-paper-recovery.js'))
})
