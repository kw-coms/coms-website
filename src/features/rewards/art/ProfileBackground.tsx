// A profile background: the art for its catalog key, cropped to the right where the subject sits. bg:plain, a key with no
// file and the moment before an image loads show the tinted gradient. An operator-uploaded image keeps its own path.
import { backgroundImageName } from '../rewards'

const IMAGES = import.meta.glob<string>('../../../assets/rewards/bg/*.webp', { eager: true, query: '?url', import: 'default' })

const TINTS: Record<string, [string, string]> = {
  'bg:plain': ['#e2e8f0', '#cbd5e1'], 'bg:grid': ['#dbeafe', '#bfdbfe'], 'bg:dots': ['#e0e7ff', '#c7d2fe'],
  'bg:circuit': ['#064e3b', '#065f46'], 'bg:topo': ['#78350f', '#92400e'], 'bg:constellation': ['#1e1b4b', '#312e81'],
  'bg:aurora': ['#134e4a', '#4c1d95'], 'bg:blueprint': ['#1e3a8a', '#1d4ed8'], 'bg:pixel': ['#831843', '#9d174d'],
  'bg:contest-gold': ['#a16207', '#ca8a04'], 'bg:contest-silver': ['#475569', '#94a3b8'], 'bg:contest-bronze': ['#7c2d12', '#c2410c'],
}

export default function ProfileBackground({ artKey, className = '', imageUrl, eager = false }: {
  artKey: string
  className?: string
  imageUrl?: string | null
  /** The profile header is the first thing on the page, so its image loads at once; thumbnails load lazily. */
  eager?: boolean
}) {
  const [from, to] = TINTS[artKey] ?? TINTS['bg:plain']
  const name = imageUrl ? null : backgroundImageName(artKey)
  const art = name ? IMAGES[`../../../assets/rewards/bg/${name}.webp`] : null
  const src = imageUrl || art
  return (
    <div aria-hidden="true" data-art-key={artKey} className={`overflow-hidden ${className}`}
      style={{ background: `linear-gradient(120deg, ${from}, ${to})` }}>
      {src && <img src={src} alt="" aria-hidden="true" decoding="async" draggable={false} loading={eager ? 'eager' : 'lazy'}
        className={`size-full object-cover ${imageUrl ? '' : 'object-[right_center]'}`} />}
    </div>
  )
}
