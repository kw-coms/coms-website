// Calls POST /study/api/run (docs/study-runner-api.md) and turns every outcome into one result type.

import { renewSessionAfter401, sessionGeneration } from '../../../services/apiClient'
import type { ExLang } from '../exercises/types'

export type RunLang = ExLang

export interface Diagnostic { line: number; column?: number; severity: 'error' | 'warning' | 'note' | string; message: string; hintKo?: string }
export interface RunOutput {
  ok: boolean
  stage: 'compile' | 'run'
  stdout: string
  stderr: string
  exitCode: number | null
  signal: string | null
  timedOut: boolean
  truncated: boolean
  timeMs: number
  diagnostics: Diagnostic[]
}

export type RunResult =
  | { kind: 'output'; output: RunOutput }
  | { kind: 'login' }
  | { kind: 'busy'; messageKo: string; retryAfterSec: number }
  | { kind: 'rejected'; messageKo: string }
  | { kind: 'network'; messageKo: string }

export type PostRunResult =
  | { kind: 'output'; data: Record<string, unknown> }
  | Exclude<RunResult, { kind: 'output' }>

export const RUN_URL = '/study/api/run'
export const MAX_CODE_BYTES = 64 * 1024
export const MAX_STDIN_BYTES = 16 * 1024
export const MAX_BODY_BYTES = 112 * 1024
// The runner answers within ~55 s (25 s queue + 15 s compile + 10 s run) and the host proxy cuts at 60 s.
const CLIENT_TIMEOUT_MS = 58_000

const bytes = (text: string) => new TextEncoder().encode(text).length

function asOutput(data: Record<string, unknown>): RunOutput {
  const diagnostics = Array.isArray(data.diagnostics)
    ? (data.diagnostics as Diagnostic[]).filter((d) => d && Number.isFinite(d.line) && typeof d.message === 'string')
    : []
  return {
    ok: data.ok !== false,
    stage: data.stage === 'compile' ? 'compile' : 'run',
    stdout: typeof data.stdout === 'string' ? data.stdout : '',
    stderr: typeof data.stderr === 'string' ? data.stderr : '',
    exitCode: typeof data.exitCode === 'number' ? data.exitCode : null,
    signal: typeof data.signal === 'string' ? data.signal : null,
    timedOut: data.timedOut === true,
    truncated: data.truncated === true,
    timeMs: typeof data.timeMs === 'number' ? data.timeMs : 0,
    diagnostics,
  }
}

export function retryAfterSeconds(header: string | null, body: unknown, fallback: number): number {
  const fromBody = body && typeof body === 'object' ? Number((body as { retryAfterSec?: unknown }).retryAfterSec) : NaN
  const value = Number(header) || fromBody || fallback
  return Math.min(Math.max(Math.ceil(value), 1), 60)
}

// AbortSignal.timeout / AbortSignal.any are missing in older Safari: fall back to a controller.
function deadline(ms: number): AbortSignal {
  if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms)
  const controller = new AbortController()
  setTimeout(() => controller.abort(new DOMException('timed out', 'TimeoutError')), ms)
  return controller.signal
}
function either(user: AbortSignal | undefined, timeout: AbortSignal): AbortSignal {
  if (!user) return timeout
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([user, timeout])
  const controller = new AbortController()
  if (user.aborted || timeout.aborted) controller.abort()
  else for (const source of [user, timeout]) source.addEventListener('abort', () => controller.abort(), { once: true })
  return controller.signal
}

/** Waits for `work` but stops waiting when the caller aborts (AbortError) or the run's deadline passes (TimeoutError); `work` itself keeps going for its other waiters. */
function settleBy<T>(work: Promise<T>, signal: AbortSignal | undefined, limit: AbortSignal | null): Promise<T | 'timeout'> {
  return new Promise((resolve, reject) => {
    const done = () => { signal?.removeEventListener('abort', onAbort); limit?.removeEventListener('abort', onLimit) }
    const onAbort = () => { done(); reject(new DOMException('aborted', 'AbortError')) }
    const onLimit = () => { done(); resolve('timeout') }
    if (signal?.aborted) return onAbort()
    if (limit?.aborted) return onLimit()
    signal?.addEventListener('abort', onAbort, { once: true })
    limit?.addEventListener('abort', onLimit, { once: true })
    work.then((value) => { done(); resolve(value) }, (error) => { done(); reject(error) })
  })
}

export async function runRemote(lang: RunLang, code: string, stdin: string, signal?: AbortSignal): Promise<RunResult> {
  if (bytes(code) > MAX_CODE_BYTES) return { kind: 'rejected', messageKo: '코드가 너무 길어요. 64KB 이하로 줄여 주세요.' }
  if (bytes(stdin) > MAX_STDIN_BYTES) return { kind: 'rejected', messageKo: '입력이 너무 길어요. 16KB 이하로 줄여 주세요.' }
  const result = await postRun({ lang, code, stdin }, signal)
  return result.kind === 'output' ? { kind: 'output', output: asOutput(result.data) } : result
}

/** Shared transport for single-run and multi-case requests. Keep auth, retry and errors identical. */
export type TournamentSubmission = { tournamentId: string; matchId: string }

export async function postRun(body: { lang: RunLang; code: string; stdin?: string; tests?: string[]; problemNumber?: number; battleCode?: string } & Partial<TournamentSubmission>, signal?: AbortSignal): Promise<PostRunResult> {
  const jsonBody = JSON.stringify(body)
  if (bytes(jsonBody) > MAX_BODY_BYTES) return { kind: 'rejected', messageKo: '요청 본문은 112 KB 이하여야 해요.' }
  let timeout: AbortSignal | null = null
  try {
    // Every attempt gets its own deadline: the retry after a renewed session must not inherit what the first one used up.
    const post = () => {
      timeout = deadline(CLIENT_TIMEOUT_MS)
      return fetch(RUN_URL, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: jsonBody,
        signal: either(signal, timeout),
      })
    }
    const generation = sessionGeneration()
    let res = await post()
    if (res.status === 401) {
      // The access cookie is short-lived: renew it through the site's own single-flight refresh (which also
      // signs the page out when the session is really gone), retry once, then ask to sign in. The refresh is
      // shared with the rest of the page and has its own deadline; this caller only waits for it until its own
      // signal or run deadline, without cancelling it for the others. Only a refresh that did not answer in time
      // gets the network message: any other failure (a 403 from the origin check, a 5xx) keeps the 401 and asks to sign in.
      const outcome = await settleBy(renewSessionAfter401(generation), signal, timeout)
      if (outcome === 'refreshed') res = await post()
      else if (outcome === 'timeout') return { kind: 'network', messageKo: '로그인 상태를 확인하지 못했어요. 잠시 뒤에 다시 시도해 주세요.' }
    }
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null
    // 401/403 mean "sign in" - except nginx's 403 for a request the browser labels cross-site, which says why.
    if (res.status === 403 && data?.error === 'rejected') return { kind: 'rejected', messageKo: typeof data.messageKo === 'string' ? data.messageKo : '이 사이트에서만 코드를 실행할 수 있어요.' }
    if (res.status === 401 || res.status === 403) return { kind: 'login' }
    if (res.status === 429) {
      const rate = data?.error === 'rate-limited'
      return {
        kind: 'busy',
        messageKo: typeof data?.messageKo === 'string' ? data.messageKo : rate ? '너무 자주 실행했어요. 잠시 뒤에 다시 시도해 주세요.' : '지금 실행 요청이 많아요. 잠시 뒤에 다시 시도해 주세요.',
        retryAfterSec: retryAfterSeconds(res.headers.get('Retry-After'), data, rate ? 10 : 5),
      }
    }
    if (res.status === 400 || res.status === 413) return { kind: 'rejected', messageKo: typeof data?.messageKo === 'string' ? data.messageKo : '요청 본문은 112 KB 이하여야 해요.' }
    // The runner explains a closed battle (409) or an unavailable feature (503) itself: show its message.
    if ((res.status === 409 || res.status === 503) && typeof data?.messageKo === 'string') {
      return { kind: res.status === 409 ? 'rejected' : 'network', messageKo: data.messageKo }
    }
    if (!res.ok || !data) return { kind: 'network', messageKo: '실행 서버가 응답하지 않아요. 잠시 뒤에 다시 시도해 주세요.' }
    return { kind: 'output', data }
  } catch (e) {
    if (signal?.aborted) throw e
    const timedOut = timeout?.aborted === true
    return { kind: 'network', messageKo: timedOut ? '실행 서버 응답이 너무 늦어요. 잠시 뒤에 다시 시도해 주세요.' : '네트워크에 연결할 수 없어요. 인터넷 연결을 확인해 주세요.' }
  }
}
