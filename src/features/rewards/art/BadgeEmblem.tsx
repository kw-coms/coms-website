// placeholder: replaced by feat/reward-art
// A plain medallion so profile v2 builds before the real badge art lands. Same props as the real component.
import { RARITY_LABELS } from '../rewards'

export type Rarity = 'COMMON' | 'RARE' | 'EPIC' | 'LEGENDARY'

const RING: Record<Rarity, string> = { COMMON: '#94a3b8', RARE: '#3b82f6', EPIC: '#8b5cf6', LEGENDARY: '#f59e0b' }
// Rarity reads without colour too: the ring thickens with each step, and a legendary one is doubled.
const RING_LINE: Record<Rarity, string> = { COMMON: '1px solid', RARE: '2px solid', EPIC: '3px solid', LEGENDARY: '4px double' }

export default function BadgeEmblem({ artKey, size = 48, rarity = 'COMMON', locked = false, imageUrl }: {
  artKey: string
  size?: number
  rarity?: Rarity | string
  locked?: boolean
  imageUrl?: string | null
}) {
  const tier: Rarity = rarity in RING ? rarity as Rarity : 'COMMON'
  const label = `${RARITY_LABELS[tier]} 등급`
  return (
    <span title={label} data-art-key={artKey} data-rarity={tier} className="inline-flex shrink-0">
      <span className="sr-only">{label}</span>
      <span aria-hidden="true" className="inline-flex items-center justify-center overflow-hidden rounded-full"
        style={{ width: size, height: size, border: `${RING_LINE[tier]} ${RING[tier]}`, background: imageUrl ? undefined : `radial-gradient(circle at 35% 30%, ${RING[tier]}55, ${RING[tier]}22)`, filter: locked ? 'grayscale(1)' : undefined, opacity: locked ? 0.45 : 1 }}>
        {imageUrl && <img src={imageUrl} alt="" className="size-full object-cover" />}
      </span>
    </span>
  )
}
