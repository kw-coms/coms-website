import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { JUDGE_TIER_FAMILIES, judgeTier } from '../study/exercises/judgeTiers'
import { JudgeTierBadge } from '../study/exercises/JudgeTierBadge'
import { useNumberedCatalog } from '../study/exercises/useNumberedCatalog'
import { listTitleClass, metaClass, rowClass, rowLinkClass, shortDate } from './profileStyles'

// The judge's tier families, harder first, with unrated last; their colours come from .judge-tier.
const TIER_FAMILIES = [...JUDGE_TIER_FAMILIES.slice(1), JUDGE_TIER_FAMILIES[0]]

/** Tier bar and recent list of a member's solved algorithm problems. Split out so the problem catalogue loads only when there is something to show. */
export default function SolvedProblems({ solved, recent }: { solved: number[]; recent: { number: number; at: string | number }[] }) {
  const catalog = useNumberedCatalog()
  const byNumber = useMemo(() => new Map(catalog.map((entry) => [entry.number, entry.problem])), [catalog])
  const families = useMemo(() => {
    const counts = new Map<string, number>()
    for (const number of solved) {
      const problem = byNumber.get(number)
      const family = problem ? judgeTier(problem).family : 'unrated'
      counts.set(family, (counts.get(family) ?? 0) + 1)
    }
    return TIER_FAMILIES.map((family) => ({ ...family, count: counts.get(family.value) ?? 0 })).filter((family) => family.count > 0)
  }, [solved, byNumber])

  return (
    <div className="space-y-4">
      <div>
        <div className="member-tier-bar flex h-3 overflow-hidden rounded-full bg-[var(--app-surface-soft)]" role="img"
          aria-label={`티어별 푼 문제: ${families.map((family) => `${family.label} ${family.count}`).join(', ')}`}>
          {families.map((family) => <span key={family.value} className="judge-tier" data-family={family.value} style={{ width: `${(family.count / solved.length) * 100}%` }} />)}
        </div>
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-[var(--app-muted)]" aria-hidden="true">
          {families.map((family) => (
            <li key={family.value} className="inline-flex items-center gap-1.5">
              <span className="member-tier-dot judge-tier" data-family={family.value} />{family.label} {family.count}
            </li>
          ))}
        </ul>
      </div>
      <div>
        <h3 className={listTitleClass}>최근 푼 문제</h3>
        <ul className="divide-y divide-[var(--app-hairline)]">
          {recent.slice(0, 5).map((entry) => {
            const problem = byNumber.get(entry.number)
            return (
              <li key={entry.number} className={rowClass}>
                <Link to={`/study/algorithms/${entry.number}`} className={rowLinkClass}>
                  {entry.number}번{problem ? ` ${problem.title}` : ''}
                </Link>
                <span className="flex shrink-0 items-center gap-2">
                  {problem && <JudgeTierBadge problem={problem} />}
                  <time className={metaClass} dateTime={new Date(entry.at).toISOString()}>{shortDate(entry.at)}</time>
                </span>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
