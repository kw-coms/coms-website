/** Sits in the map's own header row (see ProblemMap's `fold` slot), so the control is next to what it folds. Lives outside the lazy map chunk. */
export default function MapFold({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return <button type="button" className="pm-fold" aria-expanded={open} aria-controls={open ? 'problem-map' : undefined} onClick={onToggle}>{open ? '문제 지도 접기' : '문제 지도 펼치기'}</button>
}

/** What stays in the map's place while it is folded: the same header, so the toggle does not jump away. */
export function MapFolded({ onToggle }: { onToggle: () => void }) {
  return <section className="pm pm--folded" aria-label="문제 지도"><div className="pm-head"><h2>문제 지도</h2><MapFold open={false} onToggle={onToggle} /></div></section>
}
