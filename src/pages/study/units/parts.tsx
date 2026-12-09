import { Star } from 'lucide-react'
import { TIER_LABELS, type Tier } from '../units'
import type { Rated } from '../unitModel'

export function TierChip({ tier }: { tier: Tier }) {
  return <span className="unit-tiers"><span className="unit-chip unit-chip--outline">Tier {tier}</span><span className="unit-chip">{TIER_LABELS[tier]}</span></span>
}

/** "★ 9.8 (355)", or "평점 없음" while nobody rated. */
export function RatingText({ value }: { value: Rated }) {
  if (value.average === null) return <span className="unit-rating unit-rating--none"><Star size={16} aria-hidden="true" /> 아직 평점이 없어요</span>
  return <span className="unit-rating"><Star size={16} fill="currentColor" aria-hidden="true" /><b>{value.average.toFixed(1)}</b><span className="unit-rating-count" aria-hidden="true">({value.count})</span><span className="sr-only"> {value.count}명 평가</span><span className="sr-only"> 10점 만점</span></span>
}

/** Ring with the percent in words beside it. The ring is decoration; the numbers are in the text and the progressbar. */
export function ProgressRing({ percent, label }: { percent: number; label: string }) {
  const r = 26
  const c = 2 * Math.PI * r
  return <svg className="unit-ring" width="64" height="64" viewBox="0 0 64 64" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
    <circle cx="32" cy="32" r={r} fill="none" strokeWidth="6" className="unit-ring-track" />
    <circle cx="32" cy="32" r={r} fill="none" strokeWidth="6" strokeLinecap="round" className="unit-ring-bar" strokeDasharray={c} strokeDashoffset={c * (1 - percent / 100)} transform="rotate(-90 32 32)" />
  </svg>
}

export function Bar({ label, done, total, locked }: { label: string; done: number; total: number; locked?: boolean }) {
  const pct = total ? Math.round((done / total) * 100) : 0
  return <div className="unit-bar">
    <div className="unit-bar-row"><span>{label}</span><span className="unit-bar-num"><b>{locked ? '–' : done}</b> / {total}</span></div>
    <div className="unit-bar-track" role="progressbar" aria-label={`${label} 진행`} aria-valuemin={0} aria-valuemax={total} aria-valuenow={locked ? 0 : done}><span style={{ width: `${locked ? 0 : pct}%` }} /></div>
  </div>
}
