/** Phone only (styles/page-frame.css): opens the controls marked `.page-cond` inside `controls`; shows how many are set. */
export default function FilterToggle({ open, onToggle, count, controls }: { open: boolean; onToggle: () => void; count: number; controls: string }) {
  return (
    <button type="button" className="page-cond-toggle apps-chip" aria-expanded={open} aria-controls={controls} onClick={onToggle}
      aria-label={count ? `조건 ${count}개 적용 중` : '조건'}>
      조건{count > 0 && <b>{count}</b>}
    </button>
  )
}
