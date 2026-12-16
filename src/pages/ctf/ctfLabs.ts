/** Live labs on the CTF problem page (docs/ctf-live-labs.md). Pure helpers: the panel and its tests share them. */

/** The server's lab id pattern (CtfLabCatalog.ID). Only a well-formed id from the challenge detail may reach a request path. */
export const validLabId = (value: unknown): value is string => typeof value === 'string' && /^[a-z][a-z0-9-]{1,31}$/.test(value)

/** Server limits (CtfLabService.LIFETIME / IDLE), used for the bars and the idle estimate. */
export const LAB_LIFETIME_MS = 60 * 60_000
export const LAB_IDLE_MS = 15 * 60_000
/** Under this the clock turns urgent: icon and wording change, not just colour. */
export const LAB_URGENT_MS = 5 * 60_000

/** The server writes the id as 16 lowercase hex; only that shape may reach an iframe address. */
export const LAB_ID = /^[0-9a-f]{16}$/
export const labPath = (id: string): string | null => (LAB_ID.test(id) ? `/ctf-lab/i/${id}/` : null)

export type LabRun = { id: string; expiresAt: number; activityAt: number }

/** When the idle limit is estimated to hit: the server sees the lab's own requests, which the page cannot, so this is a floor refreshed by clicks and checks. */
export const idleEndsAt = (run: LabRun): number => Math.min(run.expiresAt, run.activityAt + LAB_IDLE_MS)

export function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

/** Spoken form of the same time ("12분 5초"), for screen readers and titles. */
export function speakRemaining(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return minutes > 0 ? `${minutes}분 ${seconds}초` : `${seconds}초`
}

export type LabErrorKind = 'login' | 'members' | 'disabled' | 'quota' | 'busy' | 'network' | 'ended' | 'other'
export type LabError = { kind: LabErrorKind; title: string; hint: string; retryAfterSec?: number }

type ErrorLike = { status?: number; message?: string; isNetworkError?: boolean; retryAfterSec?: number }

/** One Korean message and next step per failure the start/stop API can give (docs/ctf-live-labs.md section 4). */
export function classifyLabError(error: unknown): LabError {
  const e = (error ?? {}) as ErrorLike
  if (e.isNetworkError || (e.status === undefined && error instanceof Error)) {
    return { kind: 'network', title: '서버에 연결하지 못했어요', hint: '네트워크 상태를 확인한 뒤 다시 시도해 주세요.' }
  }
  switch (e.status) {
    case 401: return { kind: 'login', title: '로그인이 필요해요', hint: '로그인한 뒤 다시 시작해 주세요.' }
    case 403: return { kind: 'members', title: '준회원 이상만 쓸 수 있어요', hint: '실습 환경은 준회원 이상 동아리원에게 열려 있어요. 등급은 운영진에게 문의해 주세요.' }
    case 404: return { kind: 'disabled', title: '실습 준비 중', hint: '지금은 실습 환경을 열지 않았어요.' }
    case 429: return { kind: 'quota', title: '시작 횟수를 모두 썼어요', hint: '한 시간에 6번까지 시작할 수 있어요.', retryAfterSec: e.retryAfterSec }
    case 503: return { kind: 'busy', title: '지금은 실습 자리가 모두 찼어요', hint: '잠시 뒤에 다시 시도해 주세요.', retryAfterSec: e.retryAfterSec }
    default: return { kind: 'other', title: '실습을 시작하지 못했어요', hint: '잠시 뒤에 다시 시도해 주세요.' }
  }
}

/** "3분 후" style hint for a Retry-After; empty when the API gave none. */
export function retryText(sec?: number): string {
  if (!sec || sec <= 0) return ''
  return sec < 90 ? `${sec}초 뒤에 다시 시도할 수 있어요.` : `약 ${Math.ceil(sec / 60)}분 뒤에 다시 시도할 수 있어요.`
}

const RUN_KEY = 'coms-ctf-lab:v1:'
const store = () => { try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null } }
export const labRunKey = (owner: string, labId: string) => `${RUN_KEY}${owner}:${labId}`

/**
 * The running lab is remembered per member and lab, in storage shared by tabs so the lab's own address page finds it; it is checked with the server before it is used.
 * A blank owner never touches storage. A record that is expired or malformed is deleted and counts as no run.
 */
export function loadRun(owner: string, labId: string): LabRun | null {
  if (!owner) return null
  const key = labRunKey(owner, labId)
  try {
    const raw = store()?.getItem(key)
    if (raw == null) return null
    const value = JSON.parse(raw) as Partial<LabRun> | null
    if (value && typeof value.id === 'string' && LAB_ID.test(value.id) && Number.isFinite(value.expiresAt) && Number.isFinite(value.activityAt) && (value.expiresAt as number) > Date.now()) return value as LabRun
    store()?.removeItem(key)
  } catch {
    try { store()?.removeItem(key) } catch { /* storage blocked: nothing to delete */ }
  }
  return null
}
export function saveRun(owner: string, labId: string, run: LabRun | null) {
  if (!owner) return
  try {
    if (run) store()?.setItem(labRunKey(owner, labId), JSON.stringify(run))
    else store()?.removeItem(labRunKey(owner, labId))
  } catch { /* storage full or blocked: the lab still works, it just is not remembered */ }
}

/** Forget remembered labs: all of them, or all but `keepOwner`'s. On logout and when another member is on the page, so one member's instance id never reaches the next. */
export function clearLabRuns(keepOwner?: string) {
  try {
    const storage = store()
    if (!storage) return
    const keep = keepOwner ? `${RUN_KEY}${keepOwner}:` : null
    for (const key of Object.keys(storage)) if (key.startsWith(RUN_KEY) && !(keep && key.startsWith(keep))) storage.removeItem(key)
  } catch { /* storage blocked: nothing was remembered */ }
}
