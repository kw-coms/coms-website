import { useEffect, useState, useSyncExternalStore } from 'react'
import { useCalm } from '../../../../hooks/useCalm'

export const VIEW_KEY = 'kwcoms-problem-map-view:v1'
export type MapView = 'flat' | 'tilt'

/** The stored choice wins; without one visitors get the 2.5D board and members the flat one. A forced-flat context (phone, calm) never tilts. */
export function resolveView(stored: string | null, member: boolean, forcedFlat: boolean): MapView {
  if (forcedFlat) return 'flat'
  if (stored === 'flat' || stored === 'tilt') return stored
  return member ? 'flat' : 'tilt'
}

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

/** Keys solved since the member last looked at this map. The first visit has nothing to compare with, so nothing pulses. */
export function freshSince(previous: string[] | null, solved: Iterable<string>): string[] {
  if (!previous) return []
  const before = new Set(previous)
  return [...solved].filter((key) => !before.has(key))
}

export function useFreshSolved(kind: string, who: string | null, solved: ReadonlySet<string>, ready: boolean): ReadonlySet<string> {
  const [fresh, setFresh] = useState<ReadonlySet<string>>(() => new Set())
  const [done, setDone] = useState(false)
  useEffect(() => {
    if (!ready || !who || done) return
    let previous: string[] | null = null
    try { previous = JSON.parse(localStorage.getItem(seenKey(kind, who)) ?? 'null') } catch { previous = null }
    setFresh(new Set(freshSince(Array.isArray(previous) ? previous : null, solved)))
    setDone(true)
    try { localStorage.setItem(seenKey(kind, who), JSON.stringify([...solved])) } catch { /* ignore */ }
  }, [ready, who, done, kind, solved])
  return fresh
}
