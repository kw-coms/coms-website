/** The map's fold toggle. Lives outside the lazy map chunk; the map and its loading stand-in render it in the same place of the same header row, so the button survives folding and focus stays on it. */
export default function MapFold({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return <button type="button" className="pm-fold" aria-expanded={open} aria-controls={open ? 'problem-map' : undefined} onClick={onToggle}>{open ? '문제 지도 접기' : '문제 지도 펼치기'}</button>
}

/** Stands in for the lazy map while its chunk loads: the same header, so the toggle is reachable at once. */
export function MapHold({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <section id="problem-map" className={`pm${open ? '' : ' pm--folded'}`} aria-label="문제 지도">
      <div className="pm-head"><h2>문제 지도</h2><MapFold open={open} onToggle={onToggle} /></div>
      {open && <div className="pm-hold" aria-hidden="true" />}
    </section>
  )
}
