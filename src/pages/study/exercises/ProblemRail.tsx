import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import VerdictBadge from './VerdictBadge'
import type { SubmissionVerdict } from './submissions'

/** The sticky side column of a problem: the one primary action, my state, the latest verdict, the vote and the lesson. */
export default function ProblemRail({ submitTo, statusTo, solved, latest, lesson, children }: {
  submitTo: string; statusTo: string; solved: boolean
  latest?: SubmissionVerdict | 'pending'
  lesson?: { to: string; label: string }
  children?: ReactNode
}) {
  return <aside className="pj-rail" aria-label="풀이 현황">
    <Link className="ui-btn ui-btn--primary ui-btn--block" to={submitTo}>제출하기</Link>
    <dl className="pj-facts">
      <div><dt>내 상태</dt><dd data-solved={solved || undefined}>{solved ? '해결' : '미해결'}</dd></div>
      <div><dt>최근 결과</dt><dd>{latest ? <Link to={statusTo}><VerdictBadge verdict={latest} /></Link> : <Link to={statusTo}>제출 기록 없음</Link>}</dd></div>
    </dl>
    <div className="pj-rail-tools">{children}</div>
    {lesson && <p className="pj-lesson"><Link to={lesson.to}>{lesson.label}</Link></p>}
  </aside>
}
