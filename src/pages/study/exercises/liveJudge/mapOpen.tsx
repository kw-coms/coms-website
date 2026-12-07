import { useState } from 'react'

export const OPEN_KEY = 'kwcoms-problem-map-open:v1'

/** Members get the map folded (their list stays where it was); visitors get it open. The choice is remembered. */
export function useMapOpen(member: boolean) {
  const [open, setOpen] = useState(() => {
    try { const stored = localStorage.getItem(OPEN_KEY); if (stored === '1' || stored === '0') return stored === '1' } catch { /* ignore */ }
    return !member
  })
  const toggle = () => setOpen((value) => {
    try { localStorage.setItem(OPEN_KEY, value ? '0' : '1') } catch { /* ignore */ }
    return !value
  })
  return [open, toggle] as const
}

/** Sits in the page's title row, so folding the map costs the list no height. Lives outside the lazy map chunk. */
export function MapFold({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return <button type="button" className="pm-fold" aria-expanded={open} aria-controls="problem-map" onClick={onToggle}>{open ? '문제 지도 접기' : '문제 지도 펼치기'}</button>
}
