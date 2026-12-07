import { useCallback, useSyncExternalStore } from 'react'

// ponytail: favorites live in this browser only (per member). Upgrade path: a per-member API when
// members ask to see the same list on every device.
export type FavoriteKind = 'ctf' | 'algorithm'

const PREFIX = 'coms-favorites:v1:'
const listeners = new Set<() => void>()
const cache = new Map<string, readonly string[]>()
const EMPTY: readonly string[] = []

function storageKey(owner: string, kind: FavoriteKind) { return `${PREFIX}${owner}:${kind}` }
function storage() {
  try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null }
}
function read(key: string): readonly string[] {
  const cached = cache.get(key)
  if (cached) return cached
  let value: readonly string[] = EMPTY
  try {
    const parsed: unknown = JSON.parse(storage()?.getItem(key) ?? '[]')
    if (Array.isArray(parsed)) value = parsed.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 80).slice(0, 500)
  } catch { /* a damaged entry reads as an empty list */ }
  cache.set(key, value)
  return value
}
function notify() { for (const listener of listeners) listener() }
function onStorage(event: StorageEvent) {
  if (event.key !== null && !event.key.startsWith(PREFIX)) return
  if (event.key === null) cache.clear()
  else cache.delete(event.key)
  notify()
}
function subscribe(listener: () => void) {
  listeners.add(listener)
  if (listeners.size === 1 && typeof window !== 'undefined') window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0 && typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage)
      // Nobody hears storage events now, so another tab may change a list: read it again next time.
      cache.clear()
    }
  }
}

/** Starred items of one kind for one member; `owner` is the member's student id, or null when signed out. */
export function useFavorites(kind: FavoriteKind, owner: string | null | undefined) {
  const key = owner ? storageKey(owner, kind) : null
  const ids = useSyncExternalStore(subscribe, () => (key ? read(key) : EMPTY), () => EMPTY)
  const toggle = useCallback((id: string) => {
    if (!key) return
    const current = read(key)
    const next = current.includes(id) ? current.filter((item) => item !== id) : [id, ...current].slice(0, 500)
    cache.set(key, next)
    try { storage()?.setItem(key, JSON.stringify(next)) } catch { /* still starred for this visit */ }
    notify()
  }, [key])
  return { ids, has: (id: string) => ids.includes(id), toggle, enabled: Boolean(key) }
}
