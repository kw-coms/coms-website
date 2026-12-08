import { Code2, Medal, Rocket, ShieldCheck, Trophy, Award } from 'lucide-react'
import type { RecordCategory, RecordMedal } from '../../services/clubRecordApi'

const CATEGORY_ICON = { ALGORITHM: Code2, SECURITY: ShieldCheck, HACKATHON: Rocket, CONTEST: Trophy, OTHER: Award } as const

/** The tile shown where a record has no photo: the category's icon, tinted by the medal. */
export function CategoryEmblem({ category, size = 22 }: { category: RecordCategory; size?: number }) {
  const Icon = CATEGORY_ICON[category] ?? Award
  return <Icon size={size} strokeWidth={1.8} aria-hidden="true" />
}

const MEDAL_NAME: Record<RecordMedal, string> = { GOLD: '금메달', SILVER: '은메달', BRONZE: '동메달', NONE: '' }

/** A medal drawn in its own colour; the name is also in text so colour is never the only signal. */
export function MedalIcon({ medal, size = 16 }: { medal: RecordMedal; size?: number }) {
  if (medal === 'NONE') return null
  return (
    <span className={`record-medal is-${medal.toLowerCase()}`} title={MEDAL_NAME[medal]}>
      <Medal size={size} strokeWidth={2} aria-hidden="true" />
      <span className="sr-only">{MEDAL_NAME[medal]}</span>
    </span>
  )
}
