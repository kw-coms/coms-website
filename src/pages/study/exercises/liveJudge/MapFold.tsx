/** Sits in the page's title row, so folding the map costs the list no height. Lives outside the lazy map chunk. */
export default function MapFold({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return <button type="button" className="pm-fold" aria-expanded={open} aria-controls="problem-map" onClick={onToggle}>{open ? '문제 지도 접기' : '문제 지도 펼치기'}</button>
}
