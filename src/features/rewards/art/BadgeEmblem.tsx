// placeholder: replaced by feat/reward-art
// A plain medallion so profile v2 builds before the real badge art lands. Same props as the real component.

export type Rarity = 'COMMON' | 'RARE' | 'EPIC' | 'LEGENDARY'

const RING: Record<Rarity, string> = { COMMON: '#94a3b8', RARE: '#3b82f6', EPIC: '#8b5cf6', LEGENDARY: '#f59e0b' }

export default function BadgeEmblem({ artKey, size = 48, rarity = 'COMMON', locked = false, imageUrl }: {
  artKey: string
  size?: number
  rarity?: Rarity | string
  locked?: boolean
  imageUrl?: string | null
}) {
  const ring = RING[rarity as Rarity] ?? RING.COMMON
  return (
    <span aria-hidden="true" data-art-key={artKey} className="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full"
      style={{ width: size, height: size, border: `2px solid ${ring}`, background: imageUrl ? undefined : `radial-gradient(circle at 35% 30%, ${ring}55, ${ring}22)`, filter: locked ? 'grayscale(1)' : undefined, opacity: locked ? 0.45 : 1 }}>
      {imageUrl && <img src={imageUrl} alt="" className="size-full object-cover" />}
    </span>
  )
}
