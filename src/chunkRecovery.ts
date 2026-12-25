const RECOVERY_KEY_PREFIX = 'kwcoms-chunk-recovery:v1:'
const ATTEMPT_WINDOW_MS = 5 * 60_000
const WORKER_WAIT_MS = 8_000
const REFRESH_KEY = 'kwcoms-auto-refresh:v1'
const REFRESH_GAP_MS = 60_000

export type ChunkRecoveryStatus = 'idle' | 'recovering' | 'stopped'

const CHUNK_LOAD_ERROR = /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|expected a javascript module script|unable to preload css/i

export function isChunkLoadError(error: unknown): boolean {
  const message = typeof error === 'string' ? error : (error as { message?: unknown } | null)?.message
  return typeof message === 'string' && CHUNK_LOAD_ERROR.test(message)
}

async function within(task: Promise<unknown>, milliseconds: number) {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([task, new Promise((resolve) => { timer = setTimeout(resolve, milliseconds) })])
  } catch {
    // Reloading can still reach the network when the update check fails.
  } finally {
    clearTimeout(timer)
  }
}

export function createChunkRecovery(
  build: string,
  appScope: string,
  browser: Pick<Window, 'sessionStorage' | 'location' | 'caches' | 'confirm' | 'fetch'>,
  worker: ServiceWorkerContainer | undefined,
  workerWaitMs = WORKER_WAIT_MS,
) {
  const attemptKey = RECOVERY_KEY_PREFIX + build
  let status: ChunkRecoveryStatus = 'idle'
  let edits = 0
  let touched = false
  let updated = false
  let controller = worker?.controller
  let isBusy = () => false
  let pending: Promise<void> | undefined
  const listeners = new Set<() => void>()

  function publish(value: ChunkRecoveryStatus) {
    status = value
    listeners.forEach((listener) => listener())
  }

  async function getAppRegistration() {
    const registration = await worker?.getRegistration(appScope)
    return registration?.scope === appScope ? registration : undefined
  }

  async function waitForNewController() {
    if (!worker) return
    const original = worker.controller
    let onChange: () => void
    const changed = new Promise<void>((resolve) => {
      onChange = () => { if (worker.controller !== original) resolve() }
      worker.addEventListener('controllerchange', onChange)
    })
    try {
      await within(Promise.race([changed, (async () => {
        const registration = await getAppRegistration()
        if (!registration) return
        await registration.update()
        // Nothing new to install: the active worker is already current (a background check got there first), so reload now.
        if (!registration.installing && !registration.waiting) return
        await changed
      })()]), workerWaitMs)
    } finally {
      if (onChange) worker.removeEventListener('controllerchange', onChange)
    }
  }

  // Clears only this app's caches. The worker stays registered because unregistering would also drop a push subscription;
  // on a cache miss the precache route falls back to the network, so the next load gets the deployed index.html.
  async function clearAppCaches() {
    const caches = browser.caches
    if (!caches) return
    const ownCaches = (await caches.keys()).filter((key) =>
      key === 'coms-lazy-chunks' || key === `workbox-precache-v2-${appScope}`,
    )
    await Promise.all(ownCaches.map((key) => caches.delete(key)))
  }

  function reserveAttempt() {
    try {
      const storage = browser.sessionStorage
      const now = Date.now()
      const last = JSON.parse(storage.getItem(attemptKey) ?? 'null')
      const sameRun = last && now >= last.startedAt && now - last.startedAt < ATTEMPT_WINDOW_MS
      const attempt = sameRun && Number.isInteger(last.attempt) ? last.attempt + 1 : 1
      if (attempt > 2) return 0
      storage.setItem(attemptKey, JSON.stringify({ attempt, startedAt: sameRun ? last.startedAt : now }))
      return attempt
    } catch {
      // Without a durable guard, an automatic reload could loop.
      return 0
    }
  }

  function confirmReload() {
    return edits === 0 || browser.confirm('새 버전을 불러오면 저장하지 않은 입력이 사라질 수 있어요. 새로고침할까요?')
  }

  async function run(attempt: number) {
    const previousEdits = edits
    if (!confirmReload()) {
      publish('stopped')
      return
    }

    if (attempt === 1) await waitForNewController()
    else await within(clearAppCaches(), workerWaitMs)

    if (edits !== previousEdits && !confirmReload()) {
      publish('stopped')
      return
    }
    browser.location.reload()
    // A cancelled beforeunload prompt leaves this document running.
    await new Promise((resolve) => setTimeout(resolve, workerWaitMs))
    publish('stopped')
  }

  // One automatic reload a minute at most, and none without storage: a server that keeps changing its worker cannot loop the page.
  function refresh() {
    try {
      const now = Date.now()
      if (now - Number(browser.sessionStorage.getItem(REFRESH_KEY)) < REFRESH_GAP_MS) return
      browser.sessionStorage.setItem(REFRESH_KEY, String(now))
    } catch {
      return
    }
    browser.location.reload()
  }

  // Whether this page already runs the deployed version. Unknown (offline) counts as yes: nothing to load then.
  async function isDeployed() {
    try {
      return (await (await browser.fetch(appScope)).text()).includes(new URL(build).pathname)
    } catch {
      return true
    }
  }

  // Every deploy ships a new worker, which takes over the open pages. The page itself still runs the old version, so it
  // reloads as soon as that loses nothing: now if the visitor has not touched it, otherwise when they open another page.
  // busy: work that a page change does not end, or that raises no event in this document.
  function followWorker(onWaiting: () => void, busy: () => boolean) {
    isBusy = busy
    // No controller means a first visit, whose first worker brings nothing new, or a hard refresh, which loads the page
    // past the worker already installed.
    let hardRefreshed = false
    if (!controller) getAppRegistration().then((registration) => { hardRefreshed = Boolean(registration?.active) }, () => {})
    worker?.addEventListener('controllerchange', async () => {
      const first = !controller
      controller = worker.controller
      if (first && (!hardRefreshed || await isDeployed())) return
      if (status !== 'idle') return
      updated = true
      if (touched || isBusy()) onWaiting()
      else refresh()
    })
  }

  return {
    getStatus: () => status,
    followWorker,
    markTouched() { touched = true },
    pageChanged() {
      if (isBusy()) return
      // What was typed on the page the visitor left is gone or saved by now.
      edits = 0
      touched = false
      if (updated && status === 'idle') refresh()
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    markEdited() { edits++ },
    reloadManually() {
      if (confirmReload()) browser.location.reload()
    },
    recover(error: unknown) {
      if (!isChunkLoadError(error)) return
      if (status !== 'idle') return pending
      const attempt = reserveAttempt()
      if (!attempt) {
        publish('stopped')
        return
      }
      publish('recovering')
      pending = run(attempt).catch(() => publish('stopped'))
      return pending
    },
    async checkForUpdate() {
      if (status !== 'idle') return
      try { await (await getAppRegistration())?.update() } catch { /* Retry on a later visit. */ }
    },
  }
}
