import { ArrowLeft, ArrowRight } from 'lucide-react'
import './judge-catalog.css'

/** Numbered pages shared by the algorithm and CTF catalogs: previous, up to five numbers, next. */
export function JudgePagination({ page, pageCount, label, onPage }: { page: number; pageCount: number; label: string; onPage: (page: number) => void }) {
  if (pageCount <= 1) return null
  const first = Math.max(1, Math.min(page - 2, pageCount - 4))
  const numbers = Array.from({ length: Math.min(5, pageCount) }, (_, index) => first + index)
  return <nav className="judge-pagination" aria-label={label}>
    <button type="button" disabled={page === 1} onClick={() => onPage(page - 1)} aria-label="이전 페이지"><ArrowLeft size={16} /></button>
    {numbers.map((number) => <button key={number} type="button" aria-current={number === page ? 'page' : undefined} onClick={() => onPage(number)}>{number}</button>)}
    <button type="button" disabled={page === pageCount} onClick={() => onPage(page + 1)} aria-label="다음 페이지"><ArrowRight size={16} /></button>
  </nav>
}
