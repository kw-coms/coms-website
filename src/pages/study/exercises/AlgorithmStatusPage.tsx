import { useMemo } from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import MembersGate, { AuthCheckFailed } from '../../../components/MembersGate'
import PageHeading from '../../../components/PageHeading'
import { useAuth } from '../../../contexts/useAuth'
import SubmissionsTable from './SubmissionsTable'
import { SUBMISSION_VERDICTS, langName, useSubmissions } from './submissions'
import { useNumberedCatalog } from './useNumberedCatalog'
import '../study.css'
import './exercises.css'
import './judge-submissions.css'

const PAGE_SIZE = 50

/** All my submissions across problems, filterable by verdict and language. */
export default function AlgorithmStatusPage() {
  const { user, loading, authError } = useAuth()
  const query = useSubmissions()
  const catalog = useNumberedCatalog()
  const [params, setParams] = useSearchParams()
  const titles = useMemo(() => new Map(catalog.map(({ number, problem }) => [number, problem.title])), [catalog])
  const verdict = params.get('verdict') ?? ''
  const lang = params.get('lang') ?? ''
  const all = query.data ?? []
  const languages = [...new Set(all.map((row) => row.lang).filter(Boolean))]
  const filtered = all.filter((row) => (!verdict || row.verdict === verdict) && (!lang || row.lang === lang))
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const page = Math.min(Math.max(1, Number(params.get('page')) || 1), pageCount)
  const rows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  const change = (key: string, value: string) => setParams((current) => {
    const next = new URLSearchParams(current)
    if (value) next.set(key, value); else next.delete(key)
    if (key !== 'page') next.delete('page')
    return next
  }, { replace: true })

  if (loading) return <main className="study-page ex-page"><p className="study-loading" role="status">불러오는 중...</p></main>
  if (!user) return <main className="study-page ex-page">{authError ? <AuthCheckFailed /> : <MembersGate title="제출 현황은 동아리원만 볼 수 있어요" />}</main>
  return <main className="study-page ex-page judge-status-page">
    <div className="ex-container">
      <nav className="judge-sub-back" aria-label="알고리즘 메뉴"><Link to="/study/algorithms"><ArrowLeft size={16} aria-hidden="true" />알고리즘 문제</Link></nav>
      <header className="judge-status-head"><PageHeading>내 제출 현황</PageHeading><p>모든 문제에 낸 내 제출을 최신순으로 보여줘요.</p></header>
      <div className="judge-sub-filters" role="group" aria-label="제출 필터">
        <label>결과<select value={verdict} onChange={(event) => change('verdict', event.target.value)}>
          <option value="">전체 결과</option>
          {Object.entries(SUBMISSION_VERDICTS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
        <label>언어<select value={lang} onChange={(event) => change('lang', event.target.value)}>
          <option value="">전체 언어</option>
          {languages.map((key) => <option key={key} value={key}>{langName(key)}</option>)}
        </select></label>
        <p role="status">{query.isSuccess ? `${filtered.length.toLocaleString('ko-KR')}건` : ''}</p>
      </div>
      <SubmissionsTable query={query} rows={rows} caption="내 제출 목록" titles={(number) => titles.get(number)}
        emptyText={all.length ? '조건에 맞는 제출이 없어요.' : '아직 기록이 없어요. 문제를 풀어 제출해 보세요.'} />
      {pageCount > 1 && <nav className="judge-sub-pager" aria-label="제출 목록 페이지">
        <button type="button" disabled={page === 1} onClick={() => change('page', String(page - 1))} aria-label="이전 페이지"><ArrowLeft size={16} /></button>
        <span aria-current="page">{page} / {pageCount}</span>
        <button type="button" disabled={page === pageCount} onClick={() => change('page', String(page + 1))} aria-label="다음 페이지"><ArrowRight size={16} /></button>
      </nav>}
    </div>
  </main>
}
