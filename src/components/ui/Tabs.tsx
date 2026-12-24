import { useLayoutEffect, useRef } from 'react'
import { Link } from 'react-router-dom'

export type TabItem = { to: string; label: string; current: boolean; mark?: React.ReactNode }

/** Underline tabs made of links; the open one is marked with aria-current and the accent bar. */
export default function Tabs({ items, label, className = '', ...rest }: { items: TabItem[]; label: string; className?: string } & React.HTMLAttributes<HTMLElement>) {
  const row = useRef<HTMLDivElement>(null)
  // Keyed on what the row shows, not on the array (callers build a new one every render): a re-render must not undo the reader's own sideways scroll.
  const shown = items.map((tab) => `${tab.label}${tab.current ? '*' : ''}`).join('|')
  // On a narrow screen the row scrolls sideways: keep the open tab in view (scrolling the row only, never the page).
  useLayoutEffect(() => {
    const box = row.current
    const open = box?.querySelector<HTMLElement>('[aria-current="page"]')
    if (!box || !open) return
    const [tab, view] = [open.getBoundingClientRect(), box.getBoundingClientRect()]
    if (tab.right > view.right) box.scrollLeft += tab.right - view.right + 24
    else if (tab.left < view.left) box.scrollLeft -= view.left - tab.left + 24
    const mark = () => {
      const more = [box.scrollLeft > 1 && 'start', box.scrollLeft + box.clientWidth < box.scrollWidth - 1 && 'end'].filter(Boolean).join(' ')
      if (more) box.dataset.more = more; else delete box.dataset.more
    }
    mark()
    box.addEventListener('scroll', mark, { passive: true })
    window.addEventListener('resize', mark)
    return () => { box.removeEventListener('scroll', mark); window.removeEventListener('resize', mark) }
  }, [shown])
  return <nav {...rest} className={`ui-tabs ${className}`.trim()} aria-label={label}>
    <div ref={row}>{items.map((tab) => <Link key={tab.label} to={tab.to} aria-current={tab.current ? 'page' : undefined}>{tab.label}{tab.mark}</Link>)}</div>
  </nav>
}
