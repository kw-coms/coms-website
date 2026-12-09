import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import Chip from '../../../components/ui/Chip'
import Tabs from '../../../components/ui/Tabs'
import './problem-page.css'

export type HeaderTab = { to: string; label: string; current: boolean }

/**
 * The header the algorithm judge and the CTF room share: back link and actions, number and title on one baseline,
 * tier badge with chips and counts, a tier-colored rule and the sticky tabs.
 */
export default function ProblemHeader({ backTo, backLabel, number, title, family, badge, chips = [], facts = [], limits, actions, tabs, compact }: {
  backTo: string; backLabel: string; number?: number; title: string; family: string; badge: ReactNode
  chips?: string[]; facts?: string[]; limits?: ReactNode; actions?: ReactNode; tabs: HeaderTab[]; compact?: boolean
}) {
  return <>
    <header className="pj-head" data-family={family} data-compact={compact || undefined}>
    <div className="pj-top">
      <Link className="pj-back" to={backTo}>← {backLabel}</Link>
      <div className="pj-actions">{actions}</div>
    </div>
    <div className="pj-title-row">
      {number !== undefined && <span className="pj-number"><span className="sr-only">문제 </span>{number}<span className="sr-only">번</span></span>}
      <h1>{title}</h1>
    </div>
    <div className="pj-meta">
      {badge}
      {chips.length > 0 && <ul className="pj-chips" aria-label="분류">{chips.map((chip) => <li key={chip}><Chip>{chip}</Chip></li>)}</ul>}
      {facts.map((fact) => <span key={fact}>{fact}</span>)}
    </div>
    {limits}
    <div className="pj-rule" aria-hidden="true" />
    </header>
    {/* Outside the header so it can stay stuck while the page scrolls. */}
    <Tabs className="pj-tabs" label="문제 메뉴" items={tabs} data-family={family} />
  </>
}
