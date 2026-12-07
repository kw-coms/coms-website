import { RefreshCw } from 'lucide-react'
import { Link } from 'react-router-dom'
import { numberedProblemPath } from './problemNumbers'
import { formatAgo, langName, formatKst, SUBMISSION_CONTEXTS, SUBMISSION_VERDICTS, type Submission, type useSubmissions } from './submissions'

type SubmissionsQuery = ReturnType<typeof useSubmissions>

/** Loading / error / empty states plus the table; `titles` adds a problem column (all-problems status page). */
export default function SubmissionsTable({ query, rows, titles, caption, emptyText = '아직 기록이 없어요. 제출하면 여기에 쌓여요.' }: {
  query: SubmissionsQuery; rows: Submission[]; titles?: (number: number) => string | undefined; caption: string; emptyText?: string
}) {
  const refresh = <button type="button" className="judge-refresh" onClick={() => void query.refetch()} disabled={query.isFetching}>
    <RefreshCw size={15} aria-hidden="true" />{query.isFetching ? '불러오는 중' : '새로고침'}
  </button>
  if (query.isPending) return <p role="status" className="judge-sub-note">제출 기록을 불러오는 중입니다.</p>
  if (query.isError) return <p role="alert" className="judge-sub-note">제출 기록을 불러오지 못했어요. {refresh}</p>
  return <div className="judge-sub-wrap">
    <div className="judge-sub-bar">{refresh}</div>
    {rows.length === 0 ? <p className="judge-sub-note" role="status">{emptyText}</p> : <div className="judge-sub-scroll" tabIndex={0} role="region" aria-label={caption}>
      <table className="judge-sub-table">
        <caption className="sr-only">{caption}</caption>
        <thead><tr>
          <th scope="col">제출 시각</th>{titles && <th scope="col">문제</th>}<th scope="col">결과</th><th scope="col">언어</th><th scope="col">실행 시간</th><th scope="col">구분</th>
        </tr></thead>
        <tbody>{rows.map((row) => <tr key={row.id}>
          <td data-label="제출 시각"><time dateTime={new Date(row.at).toISOString()}>{formatAgo(row.at)}<small>{formatKst(row.at)}</small></time></td>
          {titles && <td data-label="문제"><Link to={numberedProblemPath(row.number)}>{row.number}번{titles(row.number) ? ` ${titles(row.number)}` : ''}</Link></td>}
          <td data-label="결과"><span className="judge-badge" data-verdict={row.verdict}>{SUBMISSION_VERDICTS[row.verdict]}</span>{row.total > 0 && <small>통과 {row.passed}/{row.total}</small>}</td>
          <td data-label="언어">{langName(row.lang)}</td>
          <td data-label="실행 시간">{row.timeMs === null ? '-' : `${row.timeMs}ms`}</td>
          <td data-label="구분">{SUBMISSION_CONTEXTS[row.context]}</td>
        </tr>)}</tbody>
      </table>
    </div>}
  </div>
}
