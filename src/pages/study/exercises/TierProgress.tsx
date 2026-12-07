import type { ReactNode } from 'react'
import './judge-catalog.css'

export type TierProgressItem = { family: string; label: string; solved: number; total: number }

/**
 * 내 진행: one bar split by tier family, each segment as wide as its family is large and filled with the tier color
 * up to the share I solved. The catalogs of the judge and of CTF both open with it.
 */
export function TierProgress({ items, summary, children }: { items: TierProgressItem[]; summary: ReactNode; children?: ReactNode }) {
  return <section className="judge-progress" aria-label="내 진행">
    <ol className="judge-progress-bar">
      {items.filter((item) => item.total > 0).map((item) => <li key={item.family} data-family={item.family} style={{ flexGrow: item.total }}>
        <span className="judge-progress-label">{item.label}<span><b>{item.solved}</b>/{item.total}</span></span>
        <span className="judge-progress-track" aria-hidden="true"><span style={{ width: `${Math.round(100 * item.solved / item.total)}%` }} /></span>
      </li>)}
    </ol>
    <p className="judge-progress-summary">{summary}{children}</p>
  </section>
}
