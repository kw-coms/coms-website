import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import MemberLink from '../../../components/MemberLink'
import { useAuth } from '../../../contexts/useAuth'
import { requestProblemSolvers } from './clubApi'

const SHOWN = 20
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' })
const formatDay = (at: number) => day.format(at).replaceAll('-', '.')
// A damaged record must not take the tab down: a time outside Date's range is shown as unknown.
const validTime = (at: unknown): at is number => typeof at === 'number' && Number.isFinite(new Date(at).getTime())

/** Members who solved this problem, first solver first. */
export default function ProblemSolvers({ number }: { number: number }) {
  const { user } = useAuth()
  const [showAll, setShowAll] = useState(false)
  const query = useQuery({
    queryKey: ['judge-solvers', user?.studentId, number],
    queryFn: ({ signal }) => requestProblemSolvers(number, signal),
    retry: false,
  })
  const solvers = Array.isArray(query.data?.solvers) ? query.data.solvers : []
  const total = Number.isSafeInteger(query.data?.total) ? query.data.total : solvers.length
  const rows = showAll ? solvers : solvers.slice(0, SHOWN)
  return <section className="judge-solvers" aria-labelledby="judge-solvers-title">
    <div className="judge-solvers-head">
      <h2 id="judge-solvers-title">푼 사람</h2>
      {query.isSuccess && <p className="judge-solvers-total"><strong>{total}</strong>명</p>}
    </div>
    {query.isPending && <p role="status" className="judge-sub-note">푼 사람을 불러오는 중입니다.</p>}
    {query.isError && <p role="alert" className="judge-sub-note">푼 사람을 불러오지 못했어요. <button type="button" className="judge-refresh" onClick={() => void query.refetch()} disabled={query.isFetching}>다시 시도</button></p>}
    {query.isSuccess && (solvers.length === 0
      ? <p role="status" className="judge-sub-note">아직 푼 사람이 없어요. 첫 번째가 되어 보세요.</p>
      : <>
        <ol className="judge-solver-list">
          {rows.map((solver, index) => <li key={`${index}:${solver.solvedAt}:${solver.name}`} data-first={index === 0 || undefined}>
            <span className="judge-solver-rank">{index + 1}</span>
            <span className="judge-solver-name"><MemberLink studentId={solver.studentId} name={solver.name ?? '이름 미확인 회원'} generation={solver.name ? solver.generation : null} dense /></span>
            {index === 0 && <span className="judge-solver-first">첫 해결</span>}
            {validTime(solver.solvedAt) ? <time dateTime={new Date(solver.solvedAt).toISOString()}>{formatDay(solver.solvedAt)}</time> : <span>날짜 모름</span>}
          </li>)}
        </ol>
        {solvers.length > SHOWN && !showAll && <button type="button" className="judge-solvers-more" onClick={() => setShowAll(true)}>모두 보기 ({solvers.length}명)</button>}
        {total > solvers.length && showAll && <p className="judge-solvers-cap">먼저 푼 {solvers.length}명까지 보여요.</p>}
      </>)}
  </section>
}
