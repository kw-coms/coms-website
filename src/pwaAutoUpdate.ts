import { createChunkRecovery, isChunkLoadError } from './chunkRecovery'
import { showToast } from './components/common/Toast'
import { hasPendingWrites } from './utils/pendingWrites'

const UPDATE_INTERVAL_MS = 5 * 60_000
const build = document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.src ?? import.meta.url
const appScope = new URL(import.meta.env.BASE_URL, window.location.href).href
export const chunkRecovery = createChunkRecovery(build, appScope, window, navigator.serviceWorker)

export function recoverChunk(error: unknown) {
  if (!import.meta.env.DEV) return chunkRecovery.recover(error)
}

export function setupPwaAutoUpdate() {
  if (import.meta.env.DEV) return
  let recoveryToastShown = false
  window.addEventListener('vite:preloadError', (event) => {
    // Let React receive the original rejection. Preventing it gives lazy routes
    // an undefined module while the asynchronous recovery is in progress.
    recoverChunk((event as Event & { payload?: unknown }).payload)
  })
  window.addEventListener('unhandledrejection', async (event) => {
    if (!isChunkLoadError(event.reason)) return
    await recoverChunk(event.reason)
    if (!recoveryToastShown && chunkRecovery.getStatus() === 'stopped') {
      recoveryToastShown = true
      showToast({
        message: '새 버전을 불러오지 못했어요.',
        action: { label: '새로고침', onClick: chunkRecovery.reloadManually },
      })
    }
  })
  chunkRecovery.followWorker(() => {
    showToast({
      message: '새 버전이 나왔어요. 다른 화면으로 가면 바뀌어요.',
      duration: 12_000,
      action: { label: '새로고침', onClick: chunkRecovery.reloadManually },
    })
    // The question box stays open across pages with its text.
  }, () => hasPendingWrites() || Boolean(document.querySelector('.coms-ask-panel[role="dialog"], [data-coms-intro]')))
  // A click inside a frame (a video) reaches this document only as a loss of focus.
  window.addEventListener('blur', () => { if (document.activeElement?.tagName === 'IFRAME') chunkRecovery.markTouched() })
  for (const type of ['pointerdown', 'keydown', 'wheel', 'input', 'dragenter']) document.addEventListener(type, chunkRecovery.markTouched, { capture: true, passive: true })
  document.addEventListener('input', chunkRecovery.markEdited, true)
  document.addEventListener('change', chunkRecovery.markEdited, true)

  const register = () => {
    import('virtual:pwa-register')
      .then(({ registerSW }) => {
        registerSW({
          immediate: true,
          // The plug-in otherwise reloads on activation, even during editing. followWorker picks the moment instead.
          onNeedReload: () => {},
          onRegisteredSW(_url, registration) {
            if (!registration) return
            const checkVisible = () => {
              if (document.visibilityState === 'visible') void chunkRecovery.checkForUpdate()
            }
            document.addEventListener('visibilitychange', checkVisible)
            window.setInterval(checkVisible, UPDATE_INTERVAL_MS)
          },
        })
      })
      .catch(() => {
        // PWA disabled (e2e builds) or unsupported browser — nothing to register.
      })
  }
  // Registering installs the precache, which competes with the first paint for the network.
  // Wait for the page's own load and an idle moment first.
  const registerWhenIdle = () => {
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(register, { timeout: 10_000 })
    else window.setTimeout(register, 3_000)
  }
  if (document.readyState === 'complete') registerWhenIdle()
  else window.addEventListener('load', registerWhenIdle, { once: true })
}
