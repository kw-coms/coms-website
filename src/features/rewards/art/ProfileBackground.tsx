// A profile background: the art for its catalog key (served by the server at /reward-art/, members only), cropped around the
// subject's focal point (FOCAL). bg:plain, a missing or refused file and the moment before an image loads show the tinted gradient. An operator-uploaded image keeps its own path.
import { useState } from 'react'

import { backgroundArtUrl, DEFAULT_FOCAL, FOCAL, TINTS } from '../rewards'

export default function ProfileBackground({ artKey, className = '', imageUrl, eager = false }: {
  artKey: string
  className?: string
  imageUrl?: string | null
  /** The profile header is the first thing on the page, so its image loads at once; thumbnails load lazily. */
  eager?: boolean
}) {
  const [from, to] = TINTS[artKey] ?? TINTS['bg:plain']
  const src = imageUrl || backgroundArtUrl(artKey)
  const [x, y] = (!imageUrl && Object.hasOwn(FOCAL, artKey) && FOCAL[artKey]) || DEFAULT_FOCAL
  // A guest (401), a file missing on the server or a failed load keeps the gradient; the failure is remembered per src.
  const [failed, setFailed] = useState<string | null>(null)
  return (
    <div aria-hidden="true" data-art-key={artKey} className={`overflow-hidden ${className}`}
      style={{ background: `linear-gradient(120deg, ${from}, ${to})` }}>
      {src && failed !== src && <img src={src} onError={() => setFailed(src)} alt="" aria-hidden="true" decoding="async" draggable={false} loading={eager ? 'eager' : 'lazy'}
        className="size-full object-cover" style={{ objectPosition: `${x}% ${y}%` }} />}
    </div>
  )
}
