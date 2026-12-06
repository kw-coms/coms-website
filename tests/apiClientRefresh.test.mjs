import assert from 'node:assert/strict'

import { request, setSessionExpiredHandler } from '../src/services/apiClient.ts'

// Minimal Response stand-in — apiClient only reads ok/status/json()/text().
function response(status, body = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() { return body },
    async text() { return JSON.stringify(body) },
  }
}

// Installs a fetch stub and returns the call log it appends to.
function stubFetch(handler) {
  const calls = []
  globalThis.fetch = async (url, options = {}) => {
    const call = { url: String(url), method: options.method || 'GET' }
    calls.push(call)
    return handler(call.url, options)
  }
  return calls
}

const refreshCalls = (calls) => calls.filter((call) => call.url.endsWith('/api/auth/refresh'))

// ─── 1. Concurrent 401s share ONE refresh, and each request retries once ─────

{
  let refreshed = false
  const calls = stubFetch(async (url) => {
    if (url.endsWith('/api/auth/refresh')) {
      // Hold the refresh open long enough for all three 401s to pile onto the
      // same in-flight promise instead of each starting its own.
      await new Promise((resolve) => setTimeout(resolve, 10))
      refreshed = true
      return response(200, {})
    }
    return refreshed ? response(200, { ok: true }) : response(401, { message: '만료' })
  })

  const results = await Promise.all([
    request('/api/community/posts?page=0'),
    request('/api/community/posts?page=1'),
    request('/api/community/posts?page=2'),
  ])

  assert.deepEqual(results, [{ ok: true }, { ok: true }, { ok: true }], 'all three requests resolve after the refresh')
  assert.equal(refreshCalls(calls).length, 1, 'exactly one POST /api/auth/refresh for three concurrent 401s')
  assert.equal(refreshCalls(calls)[0].method, 'POST')
  const dataCalls = calls.filter((call) => call.url.includes('/api/community/posts'))
  assert.equal(dataCalls.length, 6, 'three initial requests + three retries')
}

// ─── 2. A 401 that lands AFTER someone else refreshed retries without a second
//        refresh (this is the generation guard; without it the slow request
//        would kick off refresh #2 and rotate a session that is already fresh) ─

{
  const seen = new Set()
  const calls = stubFetch(async (url) => {
    if (url.endsWith('/api/auth/refresh')) return response(200, {})
    const isFirstAttempt = !seen.has(url)
    seen.add(url)
    // The slow request is still in flight while the fast one refreshes, so its
    // 401 comes from the token it was SENT with, not from the current one.
    if (url.includes('/slow')) await new Promise((resolve) => setTimeout(resolve, 25))
    return isFirstAttempt ? response(401, { message: '만료' }) : response(200, { ok: true })
  })

  const results = await Promise.all([request('/api/notices/fast'), request('/api/notices/slow')])

  assert.deepEqual(results, [{ ok: true }, { ok: true }])
  assert.equal(refreshCalls(calls).length, 1, 'the late 401 retries on the already-refreshed token, no second refresh')
  assert.equal(calls.filter((call) => call.url.includes('/slow')).length, 2, 'the late request still retries exactly once')
}

// ─── 3. Auth endpoints other than /api/auth/me never trigger a refresh ───────

{
  const calls = stubFetch(async () => response(401, { message: '비밀번호가 올바르지 않습니다.' }))

  await assert.rejects(
    () => request('/api/auth/password', { method: 'PATCH', body: JSON.stringify({}) }),
    (error) => error.status === 401,
    'a 401 on /api/auth/password surfaces to the caller',
  )

  assert.equal(refreshCalls(calls).length, 0, '/api/auth/password must never trigger a refresh')
  assert.equal(calls.length, 1, 'and must not be retried either')
}

// ─── 4. An expired session on a protected endpoint ends the session ──────────
//        The backend answers a missing/expired/revoked token with 401 and keeps
//        403 for a member without the role. A 401 whose refresh is refused means
//        the session is over; a 403 is never a reason to refresh.

{
  let expired = 0
  setSessionExpiredHandler(() => { expired += 1 })

  const calls = stubFetch(async (url) => (
    url.endsWith('/api/auth/refresh') ? response(401, {}) : response(401, { error: 'Unauthorized' })
  ))
  await assert.rejects(() => request('/api/community/posts'), (error) => error.status === 401)
  assert.equal(expired, 1, 'a 401 followed by a refused refresh must report the session as expired')
  assert.equal(
    calls.filter((call) => call.url.includes('/api/community/posts')).length,
    1,
    'nothing to retry without a fresh token',
  )

  // A permission denial: no refresh, no retry, and the member stays signed in.
  expired = 0
  const denied = stubFetch(async () => response(403, { error: 'Forbidden' }))
  await assert.rejects(() => request('/api/admin/members'), (error) => error.status === 403)
  assert.equal(refreshCalls(denied).length, 0, 'a 403 must not spend a refresh-token rotation')
  assert.equal(denied.length, 1, 'and must not be retried')
  assert.equal(expired, 0, 'a permission denial on a live session must not log the member out')

  // The refresh endpoint being unreachable or failing says nothing about the session.
  expired = 0
  stubFetch(async (url) => {
    if (url.endsWith('/api/auth/refresh')) throw new TypeError('Failed to fetch')
    return response(401, { error: 'Unauthorized' })
  })
  await assert.rejects(() => request('/api/notices'), (error) => error.isNetworkError === true && error.status === undefined)
  assert.equal(expired, 0, 'a network failure during refresh must not end the session')

  expired = 0
  stubFetch(async (url) => (
    url.endsWith('/api/auth/refresh') ? response(503, {}) : response(401, { error: 'Unauthorized' })
  ))
  await assert.rejects(() => request('/api/notices'), (error) => error.isNetworkError === true && error.status === undefined)
  assert.equal(expired, 0, 'a 5xx from the refresh endpoint must not end the session')

  setSessionExpiredHandler(null)
}

// A guest notice request must not inherit another tab's cookie or renew that session.
{
  let expired = 0
  setSessionExpiredHandler(() => { expired += 1 })
  const calls = []
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), credentials: options.credentials })
    return response(401, { error: 'Unauthorized' })
  }

  await assert.rejects(
    () => request('/api/notices', { credentials: 'omit' }),
    (error) => error.status === 401,
  )
  assert.deepEqual(calls, [{ url: '/api/notices', credentials: 'omit' }])
  assert.equal(expired, 0)
  setSessionExpiredHandler(null)
}

console.log('api client refresh contract passed')
