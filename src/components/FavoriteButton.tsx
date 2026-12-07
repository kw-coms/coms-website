import { Star } from 'lucide-react'
import './favorite-button.css'

/** A star toggle. `label` names the item so each button reads uniquely, e.g. "SQL 주입 즐겨찾기". */
export default function FavoriteButton({ active, label, onToggle, className = '' }: {
  active: boolean
  label: string
  onToggle: () => void
  className?: string
}) {
  return <button type="button" className={`favorite-button ${className}`.trim()} aria-pressed={active}
    aria-label={`${label} 즐겨찾기`} title={active ? '즐겨찾기에서 빼기' : '즐겨찾기에 추가'} onClick={onToggle}>
    <Star size={18} aria-hidden="true" fill={active ? 'currentColor' : 'none'} />
  </button>
}
