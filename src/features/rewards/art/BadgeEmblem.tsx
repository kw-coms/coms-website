// A badge: the whole 3D silhouette for its catalog key, no frame. Rarity is carried by text (sr-only, the title, and the word under a
// named badge), never by colour alone. Only the fallbacks below keep a ring.
// An operator-uploaded image keeps its own path; a key with no file falls back to a plain tinted medallion.
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { badgeImageName, RARITY_LABELS } from '../rewards'

export type Rarity = 'COMMON' | 'RARE' | 'EPIC' | 'LEGENDARY'

const IMAGES = import.meta.glob<string>('../../../assets/rewards/badges/*.webp', { eager: true, query: '?url', import: 'default' })
const imageFor = (artKey: string) => IMAGES[`../../../assets/rewards/badges/${badgeImageName(artKey)}.webp`]

// Copies of the art stacked behind the face, each a little deeper and darker: together they read as the badge's metal edge.
const EDGE_LAYERS = 16
// Below this the edge is a pixel or two and the tilt reads as jitter, so small chips stay still.
const DEPTH_MIN_SIZE = 48

const clamp01 = (value: number) => Math.min(1, Math.max(0, value))

/** A catalog badge that lifts toward the pointer, tilts after it and shows its edge. The edge copies mount on first touch,
 *  and drop again once it settles, so a page full of badges at rest costs one image each. Reduced motion keeps it still. */
function DepthBadge({ art, size }: { art: string; size: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [deep, setDeep] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  const settle = useRef<number | undefined>(undefined)
  useEffect(() => () => { window.clearTimeout(timer.current); window.clearTimeout(settle.current) }, [])
  const pose = (x: number, y: number, lift: number) => {
    const el = ref.current
    if (!el) return
    el.style.setProperty('--rx', `${(0.5 - y) * 48}deg`)
    el.style.setProperty('--ry', `${(x - 0.5) * 56}deg`)
    el.style.setProperty('--gx', `${x * 100}%`)
    el.style.setProperty('--gy', `${y * 100}%`)
    el.style.setProperty('--lift', String(lift))
  }
  const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const follow = (event: PointerEvent<HTMLSpanElement>) => {
    if (still()) return
    const box = event.currentTarget.getBoundingClientRect()
    window.clearTimeout(settle.current)
    setDeep(true)
    pose(clamp01((event.clientX - box.left) / box.width), clamp01((event.clientY - box.top) / box.height), 1)
  }
  const enter = (event: PointerEvent<HTMLSpanElement>) => {
    if (still()) return
    follow(event)
    // Ease into the first pose, then track the pointer closely.
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => { if (ref.current) ref.current.dataset.live = 'true' }, 350)
  }
  const rest = () => {
    window.clearTimeout(timer.current)
    if (ref.current) delete ref.current.dataset.live
    pose(0.5, 0.3, 0)
    // Once it has settled face-on the edge is hidden anyway: drop the copies so touched badges do not pile up layers.
    window.clearTimeout(settle.current)
    settle.current = window.setTimeout(() => setDeep(false), 400)
  }
  return (
    <span ref={ref} aria-hidden="true" className="badge-art badge-art-3d"
      style={{ width: size, height: size, '--s': `${size}px`, '--badge-mask': `url(${art})` } as CSSProperties}
      onPointerEnter={enter} onPointerMove={follow} onPointerLeave={rest} onPointerCancel={rest}
      onPointerUp={(event) => { if (event.pointerType !== 'mouse') rest() }}>
      <span className="badge-art-shadow" />
      <span className="badge-art-stack">
        {deep && Array.from({ length: EDGE_LAYERS }, (_, index) => (
          <img key={index} className="badge-art-edge" style={{ '--i': String(index + 1) } as CSSProperties} src={art} alt="" draggable={false} />
        ))}
        <img className="badge-art-face" src={art} alt="" width={size} height={size} decoding="async" draggable={false} />
        <span className="badge-art-glare" />
      </span>
    </span>
  )
}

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
  const art = imageUrl ? null : imageFor(artKey)
  return (
    <span title={label} data-art-key={artKey} data-rarity={tier} className="inline-flex shrink-0">
      <span className="sr-only">{label}</span>
      {art && !locked && size >= DEPTH_MIN_SIZE ? <DepthBadge art={art} size={size} /> : art ? (
        <span aria-hidden="true" className="badge-art" data-locked={locked} style={{ width: size, height: size }}>
          <img src={art} alt="" width={size} height={size} decoding="async" draggable={false} />
        </span>
      ) : (
        // An operator's photo (or a key with no art) keeps a rounded frame, ringed by rarity.
        <span aria-hidden="true" className="inline-flex items-center justify-center overflow-hidden rounded-full"
          style={{ width: size, height: size, border: `${RING_LINE[tier]} ${RING[tier]}`, background: imageUrl ? undefined : `radial-gradient(circle at 35% 30%, ${RING[tier]}55, ${RING[tier]}22)`, filter: locked ? 'grayscale(1)' : undefined, opacity: locked ? 0.45 : 1 }}>
          {imageUrl && <img src={imageUrl} alt="" className="size-full object-cover" />}
        </span>
      )}
    </span>
  )
}
