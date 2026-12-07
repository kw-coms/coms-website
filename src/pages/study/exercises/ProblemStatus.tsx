import { Fragment, useEffect, useRef, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { GradeReport, MappedDiagnostic } from './grade'
import { CaseDetails, OutputBox } from './ProblemParts'
import VerdictBadge from './VerdictBadge'
import { SUBMISSION_CONTEXTS, SUBMISSION_VERDICTS, formatAgo, formatKst, langName, useSubmissions, verdictOfGrade, type Submission, type SubmissionVerdict } from './submissions'

/** A submission made on this screen: pending until the grade comes back, then it carries the grade's details. */
export type Attempt = {
  key: number; at: number; lang: string
  /** Ids already in the table when it was submitted; the first row not in here is this submission. Null when the table was not loaded yet. */
  knownIds: string[] | null
  state: 'pending' | 'done' | 'failed'
  grade?: GradeReport
}

type Row = {
  key: string; label: string; verdict: SubmissionVerdict | 'pending'; passed: number; total: number; timeMs: number | null
  lang: string; at: number; context?: Submission['context']; grade?: GradeReport
}

const shortId = (id: string) => /^\d+$/.test(id) ? id : id.slice(-6)

function Details({ row, onDiagnostic }: { row: Row; onDiagnostic(diagnostic: MappedDiagnostic): void }) {
  const grade = row.grade
  if (!grade) return <p>{row.total > 0 ? `테스트 ${row.total}개 중 ${row.passed}개를 통과했어요. 입력과 출력 비교는 제출한 직후 이 화면에서만 볼 수 있어요.` : '이 제출은 자세한 기록이 없어요.'}</p>
  return <>
    <p>테스트 {grade.total}개 중 {grade.passed}개를 통과했어요.</p>
    {grade.compileError && <OutputBox title="컴파일 메시지" value={grade.stderr} />}
    {grade.diagnostics.length > 0 && <ul className="pj-diagnostics">{grade.diagnostics.map((diagnostic, index) => <li key={index}>
      <button type="button" onClick={() => onDiagnostic(diagnostic)}>{diagnostic.source === 'harness' ? '채점 코드' : `${diagnostic.line}번째 줄`}: {diagnostic.message}</button>
      {diagnostic.hintKo && <small>힌트: {diagnostic.hintKo}</small>}
    </li>)}</ul>}
    {grade.privateCases
      ? <ol className="judge-verdict-list">{grade.cases.map((test) => <li key={test.index} data-result={test.verdict}>테스트 {test.index + 1}<strong>{test.label}</strong></li>)}</ol>
      : <CaseDetails cases={grade.cases.filter((test) => test.verdict !== 'correct').slice(0, 3)} label="실패한 테스트" />}
  </>
}

/** 채점 현황: this problem's submissions, the one just sent on top, a row opening into what went wrong. */
export default function ProblemStatus({ number, attempt, onDiagnostic, notice }: {
  number: number; attempt: Attempt | null; onDiagnostic(diagnostic: MappedDiagnostic): void; notice?: React.ReactNode
}) {
  const query = useSubmissions(number)
  const server = (query.data ?? []).filter((row) => row.number === number)
  // Server times and this browser's clock can differ a little: without the old ids, a row from just before the submit still counts.
  // While the table is being refreshed it may still be the old one: do not pair the result with a row yet.
  const mine = attempt?.state === 'done' && !query.isFetching ? server.find((row) => attempt.knownIds ? !attempt.knownIds.includes(row.id) : row.at >= attempt.at - 30_000) : undefined
  const rows: Row[] = server.map((row) => ({
    key: row.id, label: shortId(row.id), verdict: row.verdict, passed: row.passed, total: row.total, timeMs: row.timeMs, lang: row.lang, at: row.at, context: row.context,
    grade: row === mine ? attempt?.grade : undefined,
  }))
  if (attempt && !mine && attempt.state !== 'failed') {
    const grade = attempt.grade
    rows.unshift({
      key: `attempt-${attempt.key}`, label: '방금', verdict: grade ? verdictOfGrade(grade) : 'pending', passed: grade?.passed ?? 0, total: grade?.total ?? 0,
      timeMs: grade ? grade.timeMs : null, lang: attempt.lang, at: attempt.at, grade,
    })
  }
  // A submission that did not pass opens by itself: what went wrong is what the member came here for.
  const finished = attempt?.state === 'done' && attempt.grade && !attempt.grade.solved ? attempt.key : null
  const autoOpen = finished === null ? null : mine ? mine.id : `attempt-${finished}`
  const [choice, setChoice] = useState<{ for: number | null; key: string | null } | null>(null)
  const open = choice && choice.for === finished ? choice.key : autoOpen
  const toggle = (key: string) => setChoice({ for: finished, key: open === key ? null : key })
  const refresh = <button type="button" className="judge-refresh" onClick={() => void query.refetch()} disabled={query.isFetching}>
    <RefreshCw size={15} aria-hidden="true" />{query.isFetching ? '불러오는 중' : '새로고침'}
  </button>

  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [attempt?.key])
  const finalGrade = attempt?.state === 'done' ? attempt.grade : undefined
  const announcement = finalGrade ? `${finalGrade.compileError ? '컴파일 에러' : SUBMISSION_VERDICTS[verdictOfGrade(finalGrade)]}${finalGrade.total > 0 ? `, ${finalGrade.passed}/${finalGrade.total} 통과` : ''}` : ''
  return <section className="pj-status" aria-labelledby="pj-status-title">
    <p className="sr-only" role="status" aria-live="polite" data-verdict-announcement>{announcement}</p>
    <div className="pj-status-head">
      <h2 id="pj-status-title" ref={heading} tabIndex={-1}>내 제출</h2>
      <div>{refresh}<Link className="pj-quiet-link" to="/study/algorithms/status">전체 채점 현황</Link></div>
    </div>
    {notice}
    {query.isPending && !attempt ? <p role="status" className="judge-sub-note">제출 기록을 불러오는 중입니다.</p>
      : query.isError && rows.length === 0 ? <p role="alert" className="judge-sub-note">제출 기록을 불러오지 못했어요.</p>
        : rows.length === 0 ? <p role="status" className="judge-sub-note">아직 기록이 없어요. 제출하면 여기에 쌓여요.</p>
          : <div className="pj-table-wrap ui-table-wrap" tabIndex={0} role="region" aria-label="이 문제의 내 제출 목록">
            <table className="pj-table ui-table">
              <caption className="sr-only">이 문제의 내 제출 목록</caption>
              <thead><tr><th scope="col">제출 번호</th><th scope="col">결과</th><th scope="col">시간</th><th scope="col">언어</th><th scope="col">제출한 시각</th></tr></thead>
              <tbody>{rows.map((row) => {
                const pending = row.verdict === 'pending'
                const expanded = open === row.key
                return <Fragment key={row.key}>
                  <tr data-pending={pending || undefined} data-open={expanded || undefined}
                    onClick={(event) => { if (!pending && !(event.target as HTMLElement).closest('button, a')) toggle(row.key) }}>
                    <td data-label="제출 번호">{pending
                      ? <span className="pj-sub-id">{row.label}</span>
                      : <button type="button" className="pj-sub-id" aria-expanded={expanded} aria-controls={`pj-detail-${row.key}`} onClick={() => toggle(row.key)}>{row.label}</button>}
                      {row.context && row.context !== 'practice' && <small>{SUBMISSION_CONTEXTS[row.context]}</small>}</td>
                    <td data-label="결과">{pending ? <span role="status"><VerdictBadge verdict="pending" /></span> : <VerdictBadge verdict={row.verdict} />}{!pending && row.total > 0 && <small>{row.passed}/{row.total} 통과</small>}</td>
                    <td data-label="시간">{row.timeMs === null ? '-' : `${row.timeMs}ms`}</td>
                    <td data-label="언어">{langName(row.lang)}</td>
                    <td data-label="제출한 시각"><time dateTime={new Date(row.at).toISOString()}>{formatAgo(row.at)}<small>{formatKst(row.at)}</small></time></td>
                  </tr>
                  {expanded && <tr className="pj-detail"><td colSpan={5} id={`pj-detail-${row.key}`}><div><Details row={row} onDiagnostic={onDiagnostic} /></div></td></tr>}
                </Fragment>
              })}</tbody>
            </table>
          </div>}
  </section>
}
