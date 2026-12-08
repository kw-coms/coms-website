import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { useCalm } from '../../../../hooks/useCalm'
import { freshSince, resolveView, VIEW_KEY, type MapView } from './mapViewRules'

export type { MapView }

const listeners = new Set<() => void>()
// Kept in memory as well: when storage refuses the write (private mode) the choice still works for this page.
let remembered: MapView | null = null
// The in-memory choice wins over what storage holds, so a write that failed still shows.
const read = () => { if (remembered) return remembered; try { return localStorage.getItem(VIEW_KEY) } catch { return null } }
export const storeView = (view: MapView) => {
  remembered = view
  try { localStorage.setItem(VIEW_KEY, view) } catch { /* see above */ }
  listeners.forEach((fn) => fn())
}
const subscribe = (fn: () => void) => {
  // Another tab changed the stored choice: that is the newer word.
  const onStorage = () => { remembered = null; fn() }
  listeners.add(fn)
  window.addEventListener('storage', onStorage)
  return () => { listeners.delete(fn); window.removeEventListener('storage', onStorage) }
}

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

const FINE = '(hover: hover) and (pointer: fine)'
/** A hand on the board cannot lay it flat without a mouse, so touch screens never get the tilted board. */
function useFinePointer() {
  return useSyncExternalStore(
    (fn) => { if (typeof window.matchMedia !== 'function') return () => undefined; const mq = window.matchMedia(FINE); mq.addEventListener('change', fn); return () => mq.removeEventListener('change', fn) },
    () => typeof window.matchMedia !== 'function' || window.matchMedia(FINE).matches,
    () => true,
  )
}

/** `forcedFlat` is true on <= 640px, without a mouse, under reduced motion and in perf lite: the toggle is hidden there. */
export function useMapView(member: boolean) {
  const stored = useSyncExternalStore(subscribe, read, () => null)
  const calm = useCalm()
  const narrow = useNarrow()
  const fine = useFinePointer()
  const forcedFlat = calm || narrow || !fine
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
