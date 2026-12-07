import { useSyncExternalStore } from 'react'
import { JUDGE_LANGUAGES, type ExLang } from './types'

export const PROGRESS_KEY = 'coms-study-exercises:v1'
export type CodeLang = ExLang | 'html' | 'css' | 'js'
export interface ProgressEntry {
  solved: boolean
  tries: number
  lastAt: number
  code: Partial<Record<CodeLang, string>>
  solvedLangs: ExLang[]
  viewed?: boolean
}
export type ProgressMap = Record<string, ProgressEntry>

// Each member keeps their own entry in this browser: `PROGRESS_KEY:<studentId>`. Signed out, the plain key is used.
let owner: string | null = null
const storageKey = () => (owner ? `${PROGRESS_KEY}:${owner}` : PROGRESS_KEY)

const empty: ProgressMap = {}
let snapshot: ProgressMap | null = null
let persistenceFailed = false
const listeners = new Set<() => void>()
const pending = new Map<string, { id: string; lang: CodeLang; code: string; timer: ReturnType<typeof setTimeout> }>()

function storage(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null }
}

export function readProgress(): ProgressMap {
  try {
    if (persistenceFailed) return snapshot ?? {}
    const handle = storage()
    if (!handle) return snapshot ?? {}
    const raw = handle.getItem(storageKey())
    const parsed: unknown = raw ? JSON.parse(raw) : {}
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const result: ProgressMap = {}
    for (const [id, value] of Object.entries(parsed)) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) continue
      const v = value as Partial<ProgressEntry>
      const code: ProgressEntry['code'] = {}
      if (v.code && typeof v.code === 'object' && !Array.isArray(v.code)) {
        for (const lang of [...JUDGE_LANGUAGES, 'html', 'css', 'js'] as const) {
          if (typeof v.code[lang] === 'string') code[lang] = v.code[lang]
        }
      }
      result[id] = {
        solved: v.solved === true,
        tries: Number.isSafeInteger(v.tries) && (v.tries ?? -1) >= 0 ? v.tries! : 0,
        lastAt: Number.isFinite(v.lastAt) && (v.lastAt ?? -1) >= 0 ? v.lastAt! : 0,
        code,
        solvedLangs: Array.isArray(v.solvedLangs) ? v.solvedLangs.filter((lang) => JUDGE_LANGUAGES.includes(lang)) : [],
        ...(v.viewed === true ? { viewed: true } : {}),
      }
    }
    return result
  } catch { return snapshot ?? {} }
}

function notify() { for (const listener of listeners) listener() }

/** Switches to a member's progress (null = signed out). The shared pre-per-member entry moves to the first member who loads it. */
export function setProgressOwner(next: string | number | null | undefined): void {
  const id = next === null || next === undefined ? null : String(next)
  if (id === owner) return
  flushSaves()
  owner = id
  persistenceFailed = false
  try {
    const handle = storage()
    const own = id ? `${PROGRESS_KEY}:${id}` : ''
    const legacy = handle?.getItem(PROGRESS_KEY)
    if (handle && id && legacy !== null && legacy !== undefined && handle.getItem(own) === null) {
      handle.setItem(own, legacy)
      handle.removeItem(PROGRESS_KEY)
    }
  } catch { /* an unreadable store starts empty */ }
  snapshot = null
  notify()
}

function write(next: ProgressMap) {
  snapshot = next
  try {
    const handle = storage()
    if (handle) { handle.setItem(storageKey(), JSON.stringify(next)); persistenceFailed = false }
    else persistenceFailed = true
  } catch { persistenceFailed = true }
  notify()
}
function update(id: string, change: (value: ProgressEntry) => ProgressEntry) {
  const data = { ...readProgress() }
  const current = data[id] ?? { solved: false, tries: 0, lastAt: 0, code: {}, solvedLangs: [] }
  data[id] = change(current)
  write(data)
}

export function saveCode(id: string, lang: CodeLang, code: string): void {
  const key = `${id}:${lang}`
  const queued = pending.get(key)
  if (queued) { clearTimeout(queued.timer); pending.delete(key) }
  update(id, (value) => ({ ...value, lastAt: Date.now(), code: { ...value.code, [lang]: code } }))
}

export function scheduleSaveCode(id: string, lang: CodeLang, code: string): void {
  const key = `${id}:${lang}`
  const previous = pending.get(key)
  if (previous) clearTimeout(previous.timer)
  const timer = setTimeout(() => { pending.delete(key); saveCode(id, lang, code) }, 450)
  pending.set(key, { id, lang, code, timer })
}

export function flushSaves(): void {
  for (const item of [...pending.values()]) saveCode(item.id, item.lang, item.code)
}

if (typeof window !== 'undefined') window.addEventListener('pagehide', flushSaves)

export function recordAttempt(id: string, lang: ExLang | 'web', solved: boolean): void {
  update(id, (value) => ({
    ...value, solved: value.solved || solved, tries: value.tries + 1, lastAt: Date.now(),
    solvedLangs: solved && lang !== 'web' && !value.solvedLangs.includes(lang) ? [...value.solvedLangs, lang] : value.solvedLangs,
  }))
}

export function markViewed(id: string): void {
  update(id, (value) => ({ ...value, viewed: true, lastAt: Date.now() }))
}

export function markOpened(id: string): void {
  update(id, (value) => ({ ...value, lastAt: Date.now() }))
}

function subscribe(listener: () => void) {
  const firstSubscriber = listeners.size === 0
  listeners.add(listener)
  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage)
  // A tab can change storage while this page has no mounted practice components.
  if (firstSubscriber && !persistenceFailed) {
    snapshot = readProgress()
    notify()
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0 && typeof window !== 'undefined') window.removeEventListener('storage', onStorage)
  }
}
function onStorage(event: StorageEvent) {
  if (event.key !== null && event.key !== storageKey()) return
  persistenceFailed = false
  snapshot = readProgress()
  notify()
}
function getSnapshot() { return snapshot ?? (snapshot = readProgress()) }
export function useProgress(): ProgressMap {
  return useSyncExternalStore(subscribe, getSnapshot, () => empty)
}
