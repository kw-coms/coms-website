const KEY = 'coms:room-code'
const CHECK_IN_PATH = '/room/check-in'
const CHANGED = 'coms:room-code-changed'

/**
 * The room QR opens /room/check-in#code=...: a fragment is never sent to a server, so the code
 * stays out of access logs and Referer headers. This runs before the router and error reporting
 * start, moves the code into this tab's sessionStorage and takes it out of the address bar, so
 * it also survives a login in between and is never part of a later request URL. It runs again on
 * every hashchange: scanning the QR in a tab that is already on this page only changes the fragment.
 */
export function captureRoomCodeFromAddress() {
  if (typeof window === 'undefined' || window.location.pathname !== CHECK_IN_PATH) return
  const hash = window.location.hash
  if (!hash.startsWith('#')) return
  const code = new URLSearchParams(hash.slice(1)).get('code')
  if (code === null) return
  try {
    if (code) {
      window.sessionStorage.setItem(KEY, code)
      window.dispatchEvent(new Event(CHANGED))
    }
  } catch {
    // Storage blocked: the code is dropped rather than kept in the address.
  }
  window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
}

/** For useSyncExternalStore: tells the page the stored code changed. */
export function subscribeRoomCode(onChange: () => void) {
  window.addEventListener(CHANGED, onChange)
  return () => window.removeEventListener(CHANGED, onChange)
}

export function peekRoomCode(): string {
  try {
    return window.sessionStorage.getItem(KEY) ?? ''
  } catch {
    return ''
  }
}

export function forgetRoomCode() {
  try {
    window.sessionStorage.removeItem(KEY)
    window.dispatchEvent(new Event(CHANGED))
  } catch {
    // Nothing stored that could be removed.
  }
}
