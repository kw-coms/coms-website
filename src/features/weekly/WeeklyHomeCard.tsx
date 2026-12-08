import { CalendarDays } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useWeeklyDigest } from './useWeeklyDigest'

/** Member home entry to /weekly: one line of counts, so it reads as news and not a menu item. */
export default function WeeklyHomeCard({ className = '' }: { className?: string }) {
  const { data } = useWeeklyDigest()
  const count = (key: string) => data?.sections.find((section) => section.key === key)?.items.length ?? 0
  const summary = data ? `일정 ${count('schedule')}건 · 새 공지 ${count('notices')}건 · 내 스터디 ${count('study')}회차` : '일정·공지·스터디를 한 번에 봅니다'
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
