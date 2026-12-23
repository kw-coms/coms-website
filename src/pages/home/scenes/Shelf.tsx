import { Children, useEffect, useRef, useState, type ElementType, type ReactNode } from 'react'
import { usePhone } from '../../../hooks/usePhone'

type Props = { as?: ElementType; className: string; label: string; children: ReactNode }

/**
 * On a phone a scene's list is one row of cards that scrolls sideways and snaps, the next card peeking in at the right edge.
 * Wider screens get the list it always was (the class is the only difference) and no position hint.
 */
export default function Shelf({ as: Tag = 'div', className, label, children }: Props) {
  const phone = usePhone()
  const ref = useRef<HTMLElement | null>(null)
  const [at, setAt] = useState(0)
  const count = Children.toArray(children).length

  useEffect(() => {
    const el = ref.current
    if (!el || !phone) return
    let raf = 0
    const measure = () => {
      raf = 0
      const box = el.getBoundingClientRect()
      const edge = box.left + (Number.parseFloat(getComputedStyle(el).scrollPaddingLeft) || 0)
      let best = 0
      let bestDist = Infinity
      Array.from(el.children).forEach((card, i) => {
        const d = Math.abs(card.getBoundingClientRect().left - edge)
        if (d < bestDist) {
          bestDist = d
          best = i
        }
      })
      // The last card cannot reach the left edge: at the end of the row it is the one in view.
      if (el.scrollLeft + el.clientWidth >= el.scrollWidth - 2) best = el.children.length - 1
      setAt(best)
    }
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(measure)
    }
    measure()
    el.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    return () => {
      el.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [phone, count])

  const list = Tag !== 'div'
  return (
    <>
      <Tag
        ref={ref}
        className={`${className} scene-shelf`}
        aria-label={list || phone ? label : undefined}
        role={!list && phone ? 'group' : undefined}
        tabIndex={phone ? 0 : undefined}
        data-cine={phone ? '' : undefined}
      >
        {children}
      </Tag>
      {phone && (
        <p className="scene-shelf__hint" aria-hidden="true">
          <span className="cine-hud">{at + 1} / {count}</span>
          <span className="scene-shelf__dots">
            {Array.from({ length: count }, (_, i) => <i key={i} data-on={i === at ? '' : undefined} />)}
          </span>
        </p>
      )}
    </>
  )
}
