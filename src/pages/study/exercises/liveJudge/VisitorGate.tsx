import { Link, useLocation } from 'react-router-dom'

/** What a signed-out visitor sees where the member's problem list is: how much there is, what it covers, and the way in. */
export default function VisitorGate({ count, unit, groups, id }: { count: number; unit: string; groups: { name: string; count: number }[]; id: string }) {
  const location = useLocation()
  return (
    <section className="judge-gate" aria-labelledby={id}>
      <h2 id={id}>{count.toLocaleString('ko-KR')}개 {unit}이 준비되어 있어요</h2>
      <ul className="judge-gate-groups" aria-label="분야">
        {groups.map((group) => <li key={group.name}>{group.name}<small>{group.count}</small></li>)}
      </ul>
      <p>회원이 되면 문제를 열어 풀고, 채점 결과와 푼 기록을 남길 수 있어요.</p>
      <Link to="/login" state={{ from: location }} className="apple-action-primary judge-gate-cta">로그인하고 풀기</Link>
    </section>
  )
}
