import { Link } from 'react-router-dom'
import './ui.css'

export type TabItem = { to: string; label: string; current: boolean }

/** Underline tabs made of links; the open one is marked with aria-current and the accent bar. */
export default function Tabs({ items, label, className = '', ...rest }: { items: TabItem[]; label: string; className?: string } & React.HTMLAttributes<HTMLElement>) {
  return <nav {...rest} className={`ui-tabs ${className}`.trim()} aria-label={label}>
    <div>{items.map((tab) => <Link key={tab.label} to={tab.to} aria-current={tab.current ? 'page' : undefined}>{tab.label}</Link>)}</div>
  </nav>
}
