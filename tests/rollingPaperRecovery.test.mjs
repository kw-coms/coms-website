import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'
import { pwaOptions } from '../vite.config.js'

const SOURCE = readFileSync(new URL('../public/rolling-paper-recovery.js', import.meta.url), 'utf8')
const SITE = 'https://coms.kw.ac.kr'

// Installs and activates the worker over a build whose main script is `oldScript`; returns the tabs it opened again.
async function takeOver({ oldScript, hadWorker = true }) {
  const listeners = {}
  const reopened = []
  const tabs = ['/snowdrop/', '/snowdrop', '/snowdrops', '/', '/faq'].map((path) => ({
    url: SITE + path,
    navigate: async (url) => { reopened.push(url.slice(SITE.length)) },
  }))
  const files = { '/index.html?__WB_REVISION__=1': '/snowdrop/ in a page is not code', '/assets/index-1.js': oldScript }
  const cache = {
    keys: async () => Object.keys(files).map((path) => ({ url: SITE + path })),
    match: async (request) => ({ text: async () => files[request.url.slice(SITE.length)] }),
  }
  const self = {
    addEventListener: (type, handler) => { listeners[type] = handler },
    registration: { active: hadWorker ? {} : null },
    clients: { claim: async () => {}, matchAll: async () => tabs },
  }
  const caches = { keys: async () => ['coms-lazy-chunks', 'workbox-precache-v2-' + SITE + '/'], open: async () => cache }
  vm.runInNewContext(SOURCE, { self, caches, URL })
  for (const type of ['install', 'activate']) {
    let pending
    listeners[type]({ waitUntil: (promise) => { pending = promise } })
    await pending
  }
  return reopened
}

test('replacing a worker from before the rolling paper opens only the /snowdrop/ tabs again', async () => {
  assert.deepEqual(await takeOver({ oldScript: 'menu("/faq")' }), ['/snowdrop/', '/snowdrop'])
})

test('a letter being written is never reloaded: the replaced site already knew the rolling paper', async () => {
  assert.deepEqual(await takeOver({ oldScript: 'menu("/snowdrop/")' }), [])
})

test('a first visit reloads nothing', async () => {
  assert.deepEqual(await takeOver({ oldScript: '', hadWorker: false }), [])
})

test('the site worker loads the recovery', () => {
  assert.ok(pwaOptions.workbox.importScripts.includes('/rolling-paper-recovery.js'))
})
