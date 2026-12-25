import { useEffect, useLayoutEffect, useState, type PropsWithChildren } from 'react'
import { Navigate, useLocation, useNavigationType } from 'react-router-dom'
import { useAuth } from '../contexts/useAuth'
import PageShell from '../components/PageShell'
import { scrollToTopInstant } from '../utils/themeColors'
import { canAccessOperationsPanel } from '../utils/roleAccess'
import { usePermissions } from '../contexts/usePermissions'
import MembersGate, { AuthCheckFailed } from '../components/MembersGate'

// Where each history entry was left, so Back and Forward land there again.
const leftAt = new Map<string, number>()
const RESTORE_WAIT_MS = 3000

/** Scrolls down once the page has grown tall enough (its list may still be loading), unless the visitor moves first. */
function restoreScroll(top: number) {
  const until = performance.now() + RESTORE_WAIT_MS
  const inputs = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const
  let frame = 0
  const stop = () => {
    cancelAnimationFrame(frame)
    for (const input of inputs) window.removeEventListener(input, stop)
  }
  const step = () => {
    if (document.documentElement.scrollHeight - window.innerHeight >= top) {
      window.scrollTo({ top, behavior: 'instant' })
      stop()
    } else if (performance.now() < until) frame = requestAnimationFrame(step)
    else stop()
  }
  for (const input of inputs) window.addEventListener(input, stop, { passive: true })
  frame = requestAnimationFrame(step)
  return stop
}

/** A new page opens at its top; Back and Forward return to where that page was left. */
export function ScrollToTop() {
  const { pathname, key } = useLocation()
  const arrival = useNavigationType()

  // Before the paint: the scroll event of a page that got shorter belongs to the entry just opened.
  useLayoutEffect(() => {
    const save = () => { leftAt.set(key, window.scrollY) }
    // A filter or "더 보기" gives the entry a new key without a scroll.
    if (arrival !== 'POP') save()
    window.addEventListener('scroll', save, { passive: true })
    return () => window.removeEventListener('scroll', save)
  }, [key, arrival])

  useEffect(() => {
    const top = arrival === 'POP' ? leftAt.get(key) : 0
    scrollToTopInstant()
    return top ? restoreScroll(top) : undefined
    // Only a change of page moves the scroll: a filter or a tab in the address does not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname])

  return null
}

export function RequireAuth({ children }: PropsWithChildren) {
  const { user, loading, authError } = useAuth()
  if (loading) return (
    <PageShell>
      <div className="rounded-lg border border-[var(--app-hairline)] bg-white/82 p-8 text-center text-[var(--app-muted)] shadow-[0_18px_45px_rgba(0,0,0,0.08)] backdrop-blur-xl">
        로그인 상태를 확인하는 중...
      </div>
    </PageShell>
  )
  if (authError) return <PageShell><AuthCheckFailed /></PageShell>
  // A guest gets a guide screen, not a redirect. The page itself is not mounted, so its API calls never fire.
  if (!user) return <PageShell><MembersGate /></PageShell>
  return children
}

// Longest RequireAdmin holds back a "no access" redirect while /api/permissions/me is still
// outstanding. A request that fails ends the wait at once; this bound is for one that never
// answers at all, which would otherwise never leave the checking screen.
export const PERMISSIONS_WAIT_MS = 10_000

export function RequireAdmin({ children }: PropsWithChildren) {
  const { user, loading, authError } = useAuth()
  const { permissions, settled } = usePermissions()
  const location = useLocation()
  const [permissionsWaitExpired, setPermissionsWaitExpired] = useState(false)
  const awaitingPermissions = Boolean(user) && !settled

  useEffect(() => {
    if (!awaitingPermissions) return undefined
    const timer = setTimeout(() => setPermissionsWaitExpired(true), PERMISSIONS_WAIT_MS)
    return () => clearTimeout(timer)
  }, [awaitingPermissions])

  const allowed = canAccessOperationsPanel(permissions)
  // Unknown permissions stay empty: wait for the effective set before denying a member
  // who may have an individual grant. A failed or timed-out lookup stays closed.
  const verdictPending = !allowed && awaitingPermissions && !permissionsWaitExpired

  if (authError && !loading) return <PageShell><AuthCheckFailed /></PageShell>
  if (loading || verdictPending) return (
    <PageShell>
      <div className="rounded-lg border border-[var(--app-hairline)] bg-white/82 p-8 text-center text-[var(--app-muted)] shadow-[0_18px_45px_rgba(0,0,0,0.08)] backdrop-blur-xl">
        {loading ? '로그인 상태를 확인하는 중...' : '권한을 확인하는 중...'}
      </div>
    </PageShell>
  )
  if (!user) return <Navigate to="/login" state={{ from: location }} replace />
  if (!allowed) return <Navigate to="/" replace />
  return children
}
