import './roomCodeBoot'
import { Component, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import './index.css'
import App from './App'
import { AuthProvider } from './contexts/AuthContext'
import { queryClient } from './services/queryClient'
import { captureError, initObservability } from './services/observability'
import { recoverChunk, setupPwaAutoUpdate } from './pwaAutoUpdate'
import { isChunkLoadError } from './chunkRecovery'
import ChunkRecoveryNotice from './components/common/ChunkRecoveryNotice'
import { applyAppearanceTheme, getStoredAppearanceTheme, getStoredThemeMode } from './utils/themeColors'
import { initPerfMode } from './utils/perfMode'
import { loadThemeStyles, startupTheme } from './utils/themeStyles'

// index.html ships dark; a visitor who chose light gets it before the first render.
document.documentElement.dataset.themeMode = getStoredThemeMode()
// data-perf = 'lite' | 'full', decided before the first render (see utils/perfMode).
initPerfMode()

const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0'

class ErrorBoundary extends Component<any, any> {
  constructor(props) {
    super(props)
    this.state = { hasError: false, chunkFailed: false }
  }

  static getDerivedStateFromError(error: unknown) {
    return { hasError: true, chunkFailed: isChunkLoadError(error) }
  }

  componentDidCatch(error, info) {
    recoverChunk(error)
    captureError(error, { componentStack: info?.componentStack })
  }

  render() {
    if (this.state.hasError) {
      if (this.state.chunkFailed) {
        return (
          <div className="mx-auto max-w-2xl px-4 py-16 sm:px-6">
            <ChunkRecoveryNotice />
          </div>
        )
      }
      return (
        <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#0a0e1a] text-white">
          <p className="text-lg font-semibold">문제가 발생했습니다.</p>
          <button
            type="button"
            onClick={() => { this.setState({ hasError: false }); window.location.href = '/' }}
            className="rounded border border-white/20 bg-white/10 px-4 py-2 text-sm font-semibold hover:bg-white/20"
          >
            홈으로 돌아가기
          </button>
        </div>
      )
    }
    return this.props.children
  }
}

setupPwaAutoUpdate()

// The appearance preset's CSS is its own file. It loads before the preset is applied and before
// the first render, so a preset page does not paint once as the default or half-styled. If it does
// not load (or takes over 3 s) this session starts as standard; the stored choice is kept for the next visit.
const storedAppearanceTheme = getStoredAppearanceTheme()
loadThemeStyles(storedAppearanceTheme).then((ok) => {
  startupTheme.theme = ok ? storedAppearanceTheme : 'standard'
  startupTheme.degraded = !ok
  applyAppearanceTheme(document.documentElement, startupTheme.theme)
  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <BrowserRouter>
            <AuthProvider>
              <App />
            </AuthProvider>
          </BrowserRouter>
        </QueryClientProvider>
      </ErrorBoundary>
    </StrictMode>,
  )
})

// Defer Sentry off the critical path: only load @sentry/react after first paint,
// when the browser is idle. initObservability already no-ops without a DSN.
const startObservability = () => initObservability({ release: `coms-website@${APP_VERSION}` })
if (typeof requestIdleCallback === 'function') {
  requestIdleCallback(startObservability)
} else {
  setTimeout(startObservability, 0)
}
