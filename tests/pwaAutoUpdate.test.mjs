import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setImmediate } from 'node:timers/promises'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { hasPendingWrites, trackWrite } from '../src/utils/pendingWrites.ts'
import { createChunkRecovery, isChunkLoadError } from '../src/chunkRecovery.ts'

const scope = 'https://coms.kw.ac.kr/'
const appCache = `workbox-precache-v2-${scope}`
const failure = new TypeError('Failed to fetch dynamically imported module: /assets/Admin-old.js')

function openPage({ stored = new Map(), build = 'old', deployed, storageError, answer = false, workerOptions = {} } = {}) {
  const events = []
  const worker = Object.assign(new EventTarget(), {
    controller: {},
    async getRegistration(url) {
      assert.equal(url, scope)
      return {
        scope,
        active: workerOptions.active ? {} : null,
        installing: workerOptions.installing ? {} : null,
        waiting: null,
        async update() {
          events.push('update')
          if (workerOptions.controls) {
            worker.controller = {}
            worker.dispatchEvent(new Event('controllerchange'))
          }
          if (workerOptions.rejects) throw new Error('network unavailable')
          return this
        },
        async unregister() { events.push('unregister'); return true },
      }
    },
  })
  const window = {
    get sessionStorage() {
      if (storageError === 'access') throw new Error('SecurityError')
      return {
        getItem: (key) => stored.get(key) ?? null,
        setItem(key, value) {
          if (storageError === 'write') throw new Error('QuotaExceededError')
          stored.set(key, value)
        },
      }
    },
    location: { reload() { events.push('reload') } },
    async fetch(url) {
      assert.equal(url, scope)
      if (!deployed) throw new TypeError('offline')
      return { text: async () => `<script type="module" src="${deployed}"></script>` }
    },
    caches: {
      async keys() { return [appCache, 'coms-lazy-chunks', 'another-app', `${appCache}lab/`] },
      async delete(key) { events.push(`delete ${key}`); return true },
    },
    confirm(message) { assert.match(message, /저장하지 않은 입력/); events.push('confirm'); return answer },
  }
  const navigator = { serviceWorker: workerOptions.disabled ? undefined : worker }
  const recovery = createChunkRecovery(build, scope, window, navigator.serviceWorker, 12)
  return { events, recovery, worker, window, navigator }
}

test('recognizes Chrome, Firefox, Safari, MIME and Vite CSS preload errors', () => {
  for (const message of [
    failure.message,
    'error loading dynamically imported module: https://coms.kw.ac.kr/assets/x.js',
    'Importing a module script failed.',
    'Failed to load module script: Expected a JavaScript module script but the server responded with a MIME type of "text/html".',
    'Unable to preload CSS for /assets/Notice-old.css',
  ]) {
    assert.equal(isChunkLoadError(new TypeError(message)), true, message)
    assert.equal(isChunkLoadError(message), true, message)
  }
  for (const error of [null, {}, new Error('Failed to fetch'), new Error('Cannot read properties of undefined')]) {
    assert.equal(isChunkLoadError(error), false, error?.message)
  }
})

test('the first failure waits for a new controller and simultaneous failures share one recovery', async () => {
  const { events, recovery, worker } = openPage({ workerOptions: { installing: true } })
  const pending = recovery.recover(failure)
  assert.equal(recovery.recover(failure), pending)
  assert.equal(recovery.getStatus(), 'recovering')
  await setImmediate()
  assert.deepEqual(events, ['update'])
  worker.controller = {}
  worker.dispatchEvent(new Event('controllerchange'))
  await pending
  assert.deepEqual(events, ['update', 'reload'])
  assert.equal(recovery.getStatus(), 'stopped', 'a document left open by a cancelled reload can offer a retry')
})

test('the same build clears only its caches once, keeps the worker registered, then stops and offers a manual reload', async () => {
  const stored = new Map()
  const first = openPage({ stored, workerOptions: { installing: true } })
  await first.recovery.recover(failure)
  assert.deepEqual(first.events, ['update', 'reload'], 'the first reload proceeds when the controller wait expires')
  const second = openPage({ stored })
  await second.recovery.recover(failure)
  assert.deepEqual(second.events, [`delete ${appCache}`, 'delete coms-lazy-chunks', 'reload'], 'no unregister: a push subscription lives on the registration')
  const third = openPage({ stored })
  await third.recovery.recover(failure)
  await third.recovery.recover(failure)
  assert.equal(third.recovery.getStatus(), 'stopped')
  assert.deepEqual(third.events, [])
  third.recovery.reloadManually()
  assert.deepEqual(third.events, ['reload'])
})

test('a new build or an independent tab starts at attempt one', async () => {
  const stored = new Map()
  await openPage({ stored }).recovery.recover(failure)
  for (const page of [openPage({ stored, build: 'new' }), openPage()]) {
    await page.recovery.recover(failure)
    assert.deepEqual(page.events, ['update', 'reload'])
  }
  const previous = openPage({ stored })
  await previous.recovery.recover(failure)
  assert.deepEqual(previous.events, [`delete ${appCache}`, 'delete coms-lazy-chunks', 'reload'])
})

test('when the update check finds nothing new to install, the first recovery reloads without waiting', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { events, window, navigator } = openPage()
  const recovery = createChunkRecovery('old', scope, window, navigator.serviceWorker, 60_000)
  void recovery.recover(failure)
  for (let tick = 0; tick < 20 && !events.includes('reload'); tick++) await setImmediate()
  assert.deepEqual(events, ['update', 'reload'], 'no time has passed: it did not sit out the 60 s controller wait')
})

test('the attempt window expires', async () => {
  const stored = new Map()
  await openPage({ stored }).recovery.recover(failure)
  const [key, value] = [...stored][0]
  stored.set(key, JSON.stringify({ ...JSON.parse(value), attempt: 2, startedAt: Date.now() - 6 * 60_000 }))
  const page = openPage({ stored })
  await page.recovery.recover(failure)
  assert.deepEqual(page.events, ['update', 'reload'])
})

for (const storageError of ['access', 'write']) {
  test(`blocked session storage (${storageError}) cannot cause a reload loop`, async () => {
    const page = openPage({ storageError })
    await page.recovery.recover(failure)
    assert.equal(page.recovery.getStatus(), 'stopped')
    assert.deepEqual(page.events, [])
  })
}

test('workers update silently in the background; edits during recovery require confirmation', async () => {
  const quiet = openPage({ workerOptions: { controls: true } })
  quiet.recovery.markEdited()
  await quiet.recovery.checkForUpdate()
  assert.deepEqual(quiet.events, ['update'])

  const { events, recovery, worker } = openPage({ workerOptions: { installing: true } })
  const pending = recovery.recover(failure)
  await setImmediate()
  recovery.markEdited()
  worker.controller = {}
  worker.dispatchEvent(new Event('controllerchange'))
  await pending
  assert.equal(recovery.getStatus(), 'stopped')
  assert.deepEqual(events, ['update', 'confirm'])

  const approved = openPage({ answer: true, workerOptions: { controls: true } })
  approved.recovery.markEdited()
  await approved.recovery.recover(failure)
  assert.deepEqual(approved.events, ['confirm', 'update', 'reload'])
})

test('only chunk errors start recovery, and a missing or failed worker still permits a guarded reload', async () => {
  for (const [workerOptions, expected] of [[{ disabled: true }, ['reload']], [{ rejects: true }, ['update', 'reload']]]) {
    const page = openPage({ workerOptions })
    assert.equal(page.recovery.recover(new Error('ordinary render error')), undefined)
    assert.equal(page.recovery.getStatus(), 'idle')
    await page.recovery.recover(failure)
    assert.deepEqual(page.events, expected)
  }
})

function deploy(page) {
  page.worker.controller = {}
  page.worker.dispatchEvent(new Event('controllerchange'))
}

test('a new version reloads an untouched page at once, and a page in use when the visitor leaves it', () => {
  let notices = 0
  const idle = openPage()
  idle.recovery.followWorker(() => notices++, () => false)
  idle.recovery.pageChanged()
  assert.deepEqual(idle.events, [], 'opening pages reloads nothing while the version is current')
  deploy(idle)
  assert.deepEqual([idle.events, notices], [['reload'], 0])

  const used = openPage()
  used.recovery.followWorker(() => notices++, () => false)
  used.recovery.markTouched()
  used.recovery.markEdited()
  deploy(used)
  assert.deepEqual([used.events, notices], [[], 1], 'work in progress is never thrown away')
  used.recovery.pageChanged()
  assert.deepEqual(used.events, ['reload'], 'no question: what was typed there is saved or left behind')
})

test('an upload or an open question box holds the reload back until a page change after it', async () => {
  const page = openPage()
  let finish
  const upload = trackWrite(new Promise((resolve) => { finish = resolve }))
  let notices = 0
  page.recovery.followWorker(() => notices++, hasPendingWrites)
  deploy(page)
  page.recovery.pageChanged()
  assert.deepEqual([page.events, notices], [[], 1], 'an untouched page waits as well')
  finish()
  await upload
  page.recovery.pageChanged()
  assert.deepEqual(page.events, ['reload'])
  await assert.rejects(trackWrite(Promise.reject(new Error('offline'))))
  assert.equal(hasPendingWrites(), false, 'a failed request does not hold it back forever')
})

test('the first worker, a running recovery, a second deploy within a minute and blocked storage reload nothing', async () => {
  const first = openPage()
  first.worker.controller = null
  const recovery = createChunkRecovery('old', scope, first.window, first.worker, 12)
  recovery.followWorker(assert.fail, () => false)
  deploy(first)
  assert.deepEqual(first.events, [], 'the first visit installs a worker; its page is current')
  deploy(first)
  assert.deepEqual(first.events, ['reload'])
  deploy(first)
  assert.deepEqual(first.events, ['reload'], 'one a minute')

  const broken = openPage({ workerOptions: { installing: true } })
  broken.recovery.followWorker(assert.fail, () => false)
  const pending = broken.recovery.recover(failure)
  await setImmediate()
  deploy(broken)
  await pending
  assert.deepEqual(broken.events, ['update', 'reload'], 'the recovery does its own single reload')

  const blocked = openPage({ storageError: 'write' })
  blocked.recovery.followWorker(assert.fail, () => false)
  deploy(blocked)
  assert.deepEqual(blocked.events, [])
})

test('a hard-refreshed page, which no worker controls, still follows the next version', async () => {
  const open = async (options) => {
    const page = openPage({ build: `${scope}assets/index-old.js`, workerOptions: { active: true }, ...options })
    page.worker.controller = null
    page.recovery = createChunkRecovery(`${scope}assets/index-old.js`, scope, page.window, page.worker, 12)
    page.notices = 0
    page.recovery.followWorker(() => page.notices++, () => false)
    await setImmediate()
    return page
  }
  const idle = await open({ deployed: '/assets/index-new.js' })
  deploy(idle)
  await setImmediate()
  assert.deepEqual(idle.events, ['reload'])

  const used = await open({ deployed: '/assets/index-new.js' })
  used.recovery.markTouched()
  deploy(used)
  await setImmediate()
  assert.deepEqual([used.events, used.notices], [[], 1], 'work in progress waits, as on any other page')
  used.recovery.pageChanged()
  assert.deepEqual(used.events, ['reload'])

  for (const deployed of ['/assets/index-old.js', undefined]) {
    const current = await open({ deployed })
    deploy(current)
    await setImmediate()
    current.recovery.pageChanged()
    assert.deepEqual([current.events, current.notices], [[], 0], 'already the deployed version, or no network to tell')
  }

  const first = await open({ deployed: '/assets/index-new.js', workerOptions: {} })
  deploy(first)
  await setImmediate()
  assert.deepEqual(first.events, [], 'a first visit has no installed worker')
})

// Exercise the integration module with Vite's compile-time values and a fake browser.
const source = readFileSync(new URL('../src/pwaAutoUpdate.ts', import.meta.url), 'utf8')
const { outputText } = ts.transpileModule(source.replaceAll('import.meta', '__vite_import_meta__'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
})

for (const dev of [false, true]) {
  test(`startup wiring in ${dev ? 'development' : 'production'}`, async () => {
    const exports = {}
    const { events, recovery, window, navigator } = openPage({ workerOptions: { controls: true } })
    const registered = []
    const toasts = []
    const document = Object.assign(new EventTarget(), { querySelector: () => null, visibilityState: 'visible', readyState: 'loading' })
    const target = new EventTarget()
    window.addEventListener = target.addEventListener.bind(target)
    window.setInterval = (callback) => registered.push(callback)
    window.requestIdleCallback = (callback) => callback()
    window.location.href = scope
    runInNewContext(outputText, {
      exports, window, document, navigator, URL,
      __vite_import_meta__: { env: { DEV: dev, BASE_URL: '/' }, url: `${scope}assets/index-old.js` },
      require(id) {
        if (id === './chunkRecovery') return { createChunkRecovery: () => recovery, isChunkLoadError }
        if (id === './components/common/Toast') return { showToast: (toast) => toasts.push(toast.message) }
        if (id === './utils/pendingWrites') return { hasPendingWrites: () => false }
        assert.equal(id, 'virtual:pwa-register')
        return { registerSW(options) { registered.push(options); options.onRegisteredSW('/sw.js', {}) } }
      },
    })
    exports.setupPwaAutoUpdate()
    await setImmediate()
    // Registration waits for the page's own load (and an idle moment), so it never competes with first paint.
    assert.deepEqual(registered, [], 'nothing registers before the page has loaded')
    target.dispatchEvent(new Event('load'))
    await setImmediate()
    if (!dev) {
      assert.equal(registered[0].immediate, true)
      registered[0].onNeedReload()
      assert.deepEqual(events, [], 'the plug-in itself cannot reload the page')
      // This visitor is using the page, so the new worker that each check brings waits.
      document.dispatchEvent(new Event('pointerdown'))
      document.dispatchEvent(new Event('visibilitychange'))
      registered[1]()
      await setImmediate()
      assert.deepEqual(events.splice(0), ['update', 'update'])
      assert.equal(toasts.length, 2)
      assert.match(toasts[0], /새 버전/)
    } else {
      assert.deepEqual(registered, [])
    }
    const preload = Object.assign(new Event('vite:preloadError', { cancelable: true }), { payload: failure })
    target.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: new Error('ordinary rejection') }))
    assert.deepEqual(events, [])
    target.dispatchEvent(preload)
    target.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: failure }))
    await setImmediate()
    assert.equal(preload.defaultPrevented, false, 'let React receive the rejected import')
    assert.deepEqual(events, dev ? [] : ['update', 'reload'])
  })
}
