import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { useCalm } from '../../../../hooks/useCalm'
import { freshSince, resolveView, VIEW_KEY, type MapView } from './mapViewRules'

export type { MapView }

const listeners = new Set<() => void>()
const read = () => { try { return localStorage.getItem(VIEW_KEY) } catch { return null } }
export const storeView = (view: MapView) => {
  try { localStorage.setItem(VIEW_KEY, view) } catch { /* private mode: the choice lasts for this page only */ }
  listeners.forEach((fn) => fn())
}
const subscribe = (fn: () => void) => { listeners.add(fn); window.addEventListener('storage', fn); return () => { listeners.delete(fn); window.removeEventListener('storage', fn) } }

const NARROW = '(max-width: 640px)'
function useNarrow() {
  const [narrow, setNarrow] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia(NARROW).matches)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia(NARROW)
    const on = () => setNarrow(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return narrow
}

/** `forcedFlat` is true on <= 640px, under reduced motion and in perf lite: the toggle is hidden there. */
export function useMapView(member: boolean) {
  const stored = useSyncExternalStore(subscribe, read, () => null)
  const calm = useCalm()
  const narrow = useNarrow()
  const forcedFlat = calm || narrow
  return { view: resolveView(stored, member, forcedFlat), forcedFlat }
}

const seenKey = (kind: string, who: string) => `kwcoms-problem-map-seen:v1:${kind}:${who}`

const EMPTY: ReadonlySet<string> = new Set()
function readSeen(kind: string, who: string): string[] | null {
  try { const value = JSON.parse(localStorage.getItem(seenKey(kind, who)) ?? 'null'); return Array.isArray(value) ? value : null } catch { return null }
}

export function useFreshSolved(kind: string, who: string | null, solved: ReadonlySet<string>, ready: boolean): ReadonlySet<string> {
  // Recomputed only when the solved set really changes; the effect below moves the "seen" mark up to date afterwards.
  const signature = [...solved].sort().join(',')
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `signature` stands for `solved`
  const fresh = useMemo(() => (ready && who ? new Set(freshSince(readSeen(kind, who), solved)) : EMPTY), [ready, who, kind, signature])
  useEffect(() => {
    if (!ready || !who) return
    try { localStorage.setItem(seenKey(kind, who), JSON.stringify(signature ? signature.split(',') : [])) } catch { /* ignore */ }
  }, [ready, who, kind, signature])
  return fresh
}
