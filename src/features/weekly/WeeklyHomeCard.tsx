import { CalendarDays } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useWeeklySummary } from './useWeeklyDigest'

/** Member home entry to /weekly: one line of counts, so it reads as news and not a menu item. */
export default function WeeklyHomeCard({ className = '' }: { className?: string }) {
  const summary = useWeeklySummary()
  return (
    <Link to="/weekly" className={`${className} flex min-h-11 items-center gap-3 rounded-xl border border-[var(--app-hairline)] bg-[var(--app-surface)] p-4`} data-testid="weekly-home-card">
      <CalendarDays size={20} aria-hidden="true" />
      <span className="min-w-0">
        <strong className="block text-sm">이번 주</strong>
        <small className="block text-xs text-[var(--app-muted)]">{summary}</small>
      </span>
    </Link>
  )
}
