import { useLayoutEffect, useRef } from 'react'
import './map-fold.css'

/** True only inside the commit where a focused fold toggle was removed, so the toggle mounted in its place takes focus. */
let handOver = false

/** The map's fold toggle. Lives outside the lazy map chunk; the map and its loading stand-in render it in the same place of the same header row, so the button survives folding and focus stays on it. */
export default function MapFold({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const ref = useRef<HTMLButtonElement>(null)
  // When the map chunk arrives, the stand-in's toggle is replaced by the map's own (a new element). Removal effects run
  // before the new toggle's layout effect in the same commit, so focus is handed over without a visible gap. Only on the
  // same page: going Back from the algorithm map to the CTF one can swap pages in one commit, and that is not a hand-over.
  useLayoutEffect(() => {
    const button = ref.current
    const page = location.pathname
    if (handOver) { handOver = false; button?.focus() }
    return () => {
      if (button && button === document.activeElement && location.pathname === page) {
        handOver = true
        queueMicrotask(() => { handOver = false })
      }
    }
  }, [])
  return <button ref={ref} type="button" className="pm-fold" aria-expanded={open} aria-controls={open ? 'problem-map' : undefined} onClick={onToggle}>{open ? '문제 지도 접기' : '문제 지도 펼치기'}</button>
}

/** Stands in for the lazy map while its chunk loads: the same header, so the toggle is reachable at once. */
export function MapHold({ kind, open, onToggle }: { kind: 'algorithm' | 'ctf'; open: boolean; onToggle: () => void }) {
  return (
    <section id="problem-map" className={`pm${open ? '' : ' pm--folded'}`} data-kind={kind} aria-label="문제 지도">
      <div className="pm-head"><h2>문제 지도</h2><MapFold open={open} onToggle={onToggle} /></div>
      {open && <div className="pm-hold" aria-hidden="true" />}
    </section>
  )
}
