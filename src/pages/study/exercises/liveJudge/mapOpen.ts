import { useCallback, useState } from 'react'

export const OPEN_KEY = 'kwcoms-problem-map-open:v1'

/**
 * The map is open for everyone until the reader folds it; that choice is remembered.
 * Only the choice is stored, never the default, so a later change of default reaches everyone who never chose.
 */
export function useMapOpen() {
  const [stored, setStored] = useState<'1' | '0' | null>(() => {
    try { const value = localStorage.getItem(OPEN_KEY); if (value === '1' || value === '0') return value } catch { /* ignore */ }
    return null
  })
  const open = stored === null ? true : stored === '1'
  // The choice also lives in memory, so folding works when storage refuses the write (private mode).
  const toggle = useCallback(() => {
    const next = open ? '0' : '1'
    setStored(next)
    try { localStorage.setItem(OPEN_KEY, next) } catch { /* ignore */ }
  }, [open])
  return [open, toggle] as const
}
