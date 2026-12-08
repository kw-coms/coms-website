import { useState } from 'react'

export const OPEN_KEY = 'kwcoms-problem-map-open:v1'

/**
 * Members get the map folded (their list stays where it was); visitors get it open. The choice is remembered.
 * Only the choice is state: what the default is depends on who is looking, which is not known until sign-in is checked,
 * so the default is worked out at render time and never stored by accident.
 */
export function useMapOpen(member: boolean) {
  const [stored, setStored] = useState<'1' | '0' | null>(() => {
    try { const value = localStorage.getItem(OPEN_KEY); if (value === '1' || value === '0') return value } catch { /* ignore */ }
    return null
  })
  const open = stored === null ? !member : stored === '1'
  // The choice also lives in memory, so folding works when storage refuses the write (private mode).
  const toggle = () => {
    const next = open ? '0' : '1'
    setStored(next)
    try { localStorage.setItem(OPEN_KEY, next) } catch { /* ignore */ }
  }
  return [open, toggle] as const
}
