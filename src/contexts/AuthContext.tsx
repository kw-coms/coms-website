import { useCallback, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react'
import type { ApiError } from '../services/apiClient'
import { getCurrentUser, logoutUser } from '../services/authApi'
import { getMyPermissions } from '../services/permissionsApi'
import { advanceSessionGeneration, clearSessionHint, hasSessionHint, sessionGeneration, setSessionExpiredHandler } from '../services/apiClient'
import { releasePushDeviceLocally, releasePushDeviceOnLogout, releasePushIfForeign, rebindExistingSubscription } from '../services/webPush'
import { setUserContext } from '../services/observability'
import { queryClient } from '../services/queryClient'
import { showToast } from '../components/common/Toast'
import { buildAuthLoadError, isLoggedOutAuthError } from './authErrors'
import { AuthContext } from './useAuth'
import { clearMemberDrafts } from '../utils/editorDraft'
import { clearNoticeReadState } from '../utils/noticeReads'
import { setProgressOwner } from '../pages/study/exercises/progress'
import { beginMemberLogout, cancelMemberLogout, finishMemberLogout, isMemberSessionCurrent, isMemberSessionFenced, restoreMemberSessionFence, setMemberSessionOwner } from '../utils/memberSession'
import { forgetDrawStorage } from '../utils/draw'
import { defaultPermissionsForRole } from '../utils/roleAccess'

const logoutChannel = 'coms:auth:logout'
const PERMISSIONS_TIMEOUT_MS = 5_000
const permissionOwner = (member) => {
  const id = member?.id ?? member?.studentId
  return id == null ? '' : JSON.stringify([id, member.role])
}
const notifyOtherTabs = (memberId?: number | string) => {
  if (memberId == null || typeof BroadcastChannel === 'undefined') return
  const channel = new BroadcastChannel(logoutChannel)
  channel.postMessage(String(memberId))
  channel.close()
}

export function AuthProvider({ children }: PropsWithChildren) {
  const [user, setUserState] = useState(null)
  const userRef = useRef(null)
  const [permissionSnapshot, setPermissionSnapshot] = useState<{ owner: string; request: string; values: string[] } | null>(null)
  const [settledPermissionsRequest, setSettledPermissionsRequest] = useState('')
  const [permissionsNonce, setPermissionsNonce] = useState(0)
  const setUser = useCallback((next, freshLogin = false) => {
    // A different member in the same tab (login without a logout in between) must not see the
    // previous member's cached member-only data, whatever query it came from.
    const previousId = userRef.current?.studentId
    if (previousId && next?.studentId !== previousId) queryClient.clear()
    if (freshLogin || permissionOwner(next) !== permissionOwner(userRef.current)) {
      setPermissionSnapshot(null)
      setSettledPermissionsRequest('')
    }
    if (freshLogin) setPermissionsNonce((value) => value + 1)
    setMemberSessionOwner(next?.studentId, freshLogin)
    setProgressOwner(next?.studentId)
    userRef.current = next
    setUserState(next)
  }, [])
  const [loading, setLoading] = useState(() => hasSessionHint())
  const [authError, setAuthError] = useState(null)
  // While a fenced tab asks the server whose session the cookies carry, a refused answer is handled by
  // that logout, which must not tell the other tabs anything.
  const checkingFencedSession = useRef(false)

  // Keep Sentry's user context in sync with the session (no-op when Sentry is disabled).
  useEffect(() => {
    setUserContext(user)
  }, [user])

  // A subscription left by another member (or whose owner is unknown) is dropped from this browser
  // as soon as someone else is signed in; the retry after a failed unsubscribe happens here too.
  const signedInMemberId = user?.id
  useEffect(() => {
    if (signedInMemberId == null) return
    // Signing in again as the same member leaves the device on the old login session on the server,
    // which would end with it: re-register under the new one (quietly; a refusal changes nothing).
    void releasePushIfForeign(signedInMemberId).then(() => rebindExistingSubscription(signedInMemberId)).catch(() => undefined)
  }, [signedInMemberId])

  // Read by the session-expired handler below, which is registered once and must see the
  // current session rather than the one captured when it was created.
  // A request the server will no longer authenticate, together with a refresh it refuses,
  // means the session is truly gone: clear it so route guards redirect to /login instead of
  // leaving a logged-in shell whose every panel errors.
  useEffect(() => {
    setSessionExpiredHandler(() => {
      setLoading(false)
      // Logged-out visitors reach this on every page load (/me is refused, and so is the
      // refresh). There is no session to end, and clearing the query cache here would cancel
      // the public queries that are still loading.
      if (!userRef.current || checkingFencedSession.current) return
      notifyOtherTabs(userRef.current.id)
      forgetDrawStorage(userRef.current.id)
      void releasePushDeviceLocally()
      setUser(null)
      queryClient.clear()
      showToast({ message: '로그인이 만료되었습니다. 다시 로그인해주세요.' })
    })
    return () => setSessionExpiredHandler(null)
  }, [setUser])

  useEffect(() => {
    let mounted = true

    if (!hasSessionHint()) {
      queueMicrotask(() => { if (mounted) setLoading(false) })
      return () => { mounted = false }
    }
    const started = sessionGeneration()

    // A transient blip (backend restart / deploy window / network hiccup) should
    // not log the user out. Retry /me a few times on non-auth errors (no status
    // or 5xx) with backoff before giving up; a real 401/403 is not retried.
    const isTransient = (error: unknown) => {
      if (isLoggedOutAuthError(error)) return false
      const status = Number((error as Partial<ApiError>)?.status)
      return !Number.isFinite(status) || status >= 500
    }
    const delays = [600, 1500]
    const load = async () => {
      for (let attempt = 0; ; attempt++) {
        try {
          const data = await getCurrentUser()
          if (mounted && sessionGeneration().session === started.session) { setUser(data); setAuthError(null) }
          return
        } catch (error) {
          if (attempt < delays.length && isTransient(error)) {
            await new Promise((r) => setTimeout(r, delays[attempt]))
            if (!mounted || sessionGeneration().session !== started.session) return
            continue
          }
          if (!mounted || sessionGeneration().session !== started.session) return
          setUser(null)
          // A session that no longer exists must not leave this browser subscribed for its member.
          if (isLoggedOutAuthError(error)) void releasePushDeviceLocally()
          setAuthError(isLoggedOutAuthError(error) ? null : buildAuthLoadError(error))
          return
        }
      }
    }
    load().finally(() => {
      if (mounted && sessionGeneration().session === started.session) setLoading(false)
    })

    return () => {
      mounted = false
    }
  }, [setUser])

  const owner = permissionOwner(user)
  // Which permissions request has come back, successfully or not. `permissions === null` alone
  // cannot tell "still on its way" from "failed", and a route guard has to: it waits for the
  // first and must not wait for the second.
  const permissionsRequest = owner ? `${owner}|${permissionsNonce}` : ''
  const permissions = permissionSnapshot?.request === permissionsRequest ? permissionSnapshot.values : null
  const permissionsSettled = Boolean(permissionsRequest) && settledPermissionsRequest === permissionsRequest
  // Controls can use the last answer for this member and role, or the role's defaults on first load.
  const previousPermissions = permissionSnapshot?.owner === owner ? permissionSnapshot.values : null
  const displayPermissions = permissions ?? (permissionsSettled ? previousPermissions ?? defaultPermissionsForRole(user?.role) : null)

  // 로그인한 사용자가 바뀌면(또는 권한 매트릭스를 저장한 뒤) 유효 권한을 다시 읽는다.
  useEffect(() => {
    if (!permissionsRequest) return undefined
    let mounted = true
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), PERMISSIONS_TIMEOUT_MS)
    getMyPermissions(controller.signal)
      .then((data) => {
        if (mounted && Array.isArray(data?.permissions)) {
          setPermissionSnapshot({ owner, request: permissionsRequest, values: data.permissions })
        }
      })
      .catch(() => { /* Keep the previous snapshot for display only. */ })
      .finally(() => {
        clearTimeout(timeout)
        if (mounted) setSettledPermissionsRequest(permissionsRequest)
      })
    return () => {
      mounted = false
      clearTimeout(timeout)
      controller.abort()
    }
  }, [owner, permissionsRequest])

  const refreshPermissions = useCallback(() => {
    setPermissionsNonce((value) => value + 1)
  }, [])

  const login = useCallback(async (data) => {
    advanceSessionGeneration()
    const started = sessionGeneration()
    setLoading(false)
    setAuthError(null)
    if (data) {
      setUser(data, true)
    }
    try {
      const currentUser = await getCurrentUser()
      if (sessionGeneration().session === started.session) setUser(currentUser, !data)
    } catch {
      // The login response is already authoritative for the visible session state.
    }
  }, [setUser])

  // Forget the session on this device without asking the server. Called on its own when the
  // server has already ended it — a password change revokes every token the member holds.
  // `shared` false: the cookies may now carry another account's session (signed in from another tab), so the
  // session hint, the owner record and this browser's push subscription are that account's and stay as they are.
  const clearSession = useCallback((notify = true, shared = true) => {
    // The session-expired handler reads this ref; clearing it now keeps a request that fails
    // before the next render from announcing an expiry on top of the caller's own message.
    if (notify) notifyOtherTabs(userRef.current?.id)
    forgetDrawStorage(userRef.current?.id)
    if (shared) void releasePushDeviceLocally()
    setUser(null)
    if (shared) clearSessionHint()
    else advanceSessionGeneration()
    setLoading(false)
    setAuthError(null)
    // Drop every cached query so the next account on a shared device can't see the previous
    // user's community list, bookmarks, or vote state (query keys aren't scoped per user).
    queryClient.clear()
  }, [setUser])

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return undefined
    const channel = new BroadcastChannel(logoutChannel)
    channel.onmessage = (event) => {
      if (userRef.current && event.data === String(userRef.current.id)) clearSession(false)
    }
    return () => channel.close()
  }, [clearSession])

  const logout = useCallback(async () => {
    const owner = userRef.current?.studentId
    // Another tab's login or logout fences this one (ended, and a reload keeps it ended), yet it still shows the
    // member. The cookies are shared and only the server knows whose session they carry now: the same member
    // takes the session back so the logout below can run; anyone else, or none, means this tab's own session is
    // already over, and ending it here must not touch what belongs to the other tab. A logout in flight is left alone.
    let readopted = false
    if (owner != null && isMemberSessionFenced(owner)) {
      let current = null
      checkingFencedSession.current = true
      try {
        current = await getCurrentUser()
      } catch (error) {
        if (!isLoggedOutAuthError(error)) {
          showToast({ message: '로그인 상태를 확인하지 못했습니다. 잠시 후 다시 시도해주세요.', tone: 'error' })
          return false
        }
      } finally {
        checkingFencedSession.current = false
      }
      if (userRef.current?.studentId !== owner) return false
      if (current?.studentId == null || String(current.studentId) !== String(owner)) {
        clearSession(false, false)
        showToast({ message: '이 탭의 로그인은 이미 끝난 상태였습니다.' })
        return true
      }
      setMemberSessionOwner(owner, true)
      readopted = true
    }
    if (!isMemberSessionCurrent(owner)) return false
    if (!beginMemberLogout()) {
      if (readopted) restoreMemberSessionFence()
      showToast({ message: '로그아웃 상태를 동기화하지 못했습니다. 잠시 후 다시 시도해주세요.', tone: 'error' })
      return false
    }
    // Before the session ends, so the server can still be asked to forget this device.
    await releasePushDeviceOnLogout()
    try {
      await logoutUser()
    } catch {
      if (readopted) restoreMemberSessionFence()
      else cancelMemberLogout()
      // The auth cookies are HttpOnly, so only the server can end the session. If the request
      // did not go through, the member is still signed in and a reload would bring the account
      // straight back: keep the session on screen and say so rather than show a logged-out shell.
      showToast({ message: '로그아웃하지 못했습니다. 아직 로그인된 상태이니 잠시 후 다시 시도해주세요.', tone: 'error' })
      return false
    }
    // A deliberate logout on a shared browser clears this member's drafts and session data, except the
    // per-member exercise progress (`coms-study-exercises:v1:<id>`), which stays for their next sign-in. A session that
    // merely expired keeps its drafts so the member can sign back in and finish the post.
    finishMemberLogout()
    clearMemberDrafts(owner)
    clearNoticeReadState(owner)
    clearSession()
    return true
  }, [clearSession])

  const refreshUser = useCallback(async () => {
    setAuthError(null)
    const started = sessionGeneration()
    const currentUser = await getCurrentUser()
    if (sessionGeneration().session === started.session) setUser(currentUser)
    return sessionGeneration().session === started.session ? currentUser : userRef.current
  }, [setUser])

  const retryAuth = useCallback(async () => {
    setLoading(true)
    setAuthError(null)
    const started = sessionGeneration()
    try {
      const currentUser = await getCurrentUser()
      if (sessionGeneration().session !== started.session) return userRef.current
      setUser(currentUser)
      return currentUser
    } catch (error) {
      if (sessionGeneration().session !== started.session) return userRef.current
      setUser(null)
      if (isLoggedOutAuthError(error)) {
        setAuthError(null)
        return null
      }
      const nextError = buildAuthLoadError(error)
      setAuthError(nextError)
      return null
    } finally {
      if (sessionGeneration().session === started.session) setLoading(false)
    }
  }, [setUser])

  const value = useMemo(
    () => ({
      user, loading, authError, permissions, displayPermissions, permissionsSettled, refreshPermissions,
      login, logout, clearSession, refreshUser, retryAuth, setUser,
    }),
    [user, loading, authError, permissions, displayPermissions, permissionsSettled, refreshPermissions, login, logout, clearSession, refreshUser, retryAuth, setUser]
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
