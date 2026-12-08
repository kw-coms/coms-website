export const VIEW_KEY = 'kwcoms-problem-map-view:v1'
export type MapView = 'flat' | 'tilt'

/** The stored choice wins; without one visitors get the 2.5D board and members the flat one. A forced-flat context (phone, calm) never tilts. */
export function resolveView(stored: string | null, member: boolean, forcedFlat: boolean): MapView {
  if (forcedFlat) return 'flat'
  if (stored === 'flat' || stored === 'tilt') return stored
  return member ? 'flat' : 'tilt'
}

/** Keys solved since the member last looked at this map. The first visit has nothing to compare with, so nothing pulses. */
export function freshSince(previous: string[] | null, solved: Iterable<string>): string[] {
  if (!previous) return []
  const before = new Set(previous)
  return [...solved].filter((key) => !before.has(key))
}
