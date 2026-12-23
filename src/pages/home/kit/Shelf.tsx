import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import './shelf.css'

// A horizontal shelf for phones: panes in a native scroll-snap row, each about 84% wide so the next one peeks. Touch scrolling is the
// browser's own. The theme draws the panes and a position hint (`hint` gets the current index and a way to go to another pane).
// Keyboard focus inside a pane scrolls that pane into view by itself (the browser does it); `index` follows the scroll position.

export type ShelfPane = { key: string; label: string; node: ReactNode }
export type ShelfHint = { index: number; count: number; labels: string[]; go: (to: number) => void }

export default function Shelf({ label, panes, className = '', calm = false, hint, hintFirst = false }: {
  label: string
  panes: ShelfPane[]
  className?: string
  calm?: boolean
  hint?: (state: ShelfHint) => ReactNode
  hintFirst?: boolean
}) {
  const track = useRef<HTMLDivElement | null>(null)
  const [index, setIndex] = useState(0)
  const count = panes.length

  const read = useCallback(() => {
    const el = track.current
    if (!el) return
    const kids = [...el.children] as HTMLElement[]
    const pad = parseFloat(getComputedStyle(el).scrollPaddingLeft) || 0
    if (el.scrollLeft >= el.scrollWidth - el.clientWidth - 2) { setIndex(kids.length - 1); return }
    let best = 0
    let gap = Infinity
    kids.forEach((kid, i) => { const d = Math.abs(kid.offsetLeft - pad - el.scrollLeft); if (d < gap) { gap = d; best = i } })
    setIndex(best)
  }, [])

  useEffect(() => {
    const el = track.current
    if (!el) return
    let frame = 0
    const on = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; read() }) }
    el.addEventListener('scroll', on, { passive: true })
    window.addEventListener('resize', on)
    return () => { el.removeEventListener('scroll', on); window.removeEventListener('resize', on); if (frame) cancelAnimationFrame(frame) }
  }, [read])

  const go = useCallback((to: number) => {
    const kid = track.current?.children[Math.min(count - 1, Math.max(0, to))] as HTMLElement | undefined
    kid?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', inline: 'start', block: 'nearest' })
  }, [calm, count])

  const hintEl = hint && count > 1 ? hint({ index, count, labels: panes.map((p) => p.label), go }) : null
  return (
    <div className={`ks-shelf ${className}`.trim()} data-index={index} data-count={count}>
      {hintFirst && hintEl}
      <div className="ks-shelf__track" ref={track} role="group" aria-label={label}>
        {panes.map((p, i) => (
          <div key={p.key} className="ks-shelf__pane" role="group" aria-roledescription="칸" aria-label={`${i + 1}/${count} ${p.label}`} data-on={i === index ? '' : undefined}>{p.node}</div>
        ))}
      </div>
      {!hintFirst && hintEl}
    </div>
  )
}
