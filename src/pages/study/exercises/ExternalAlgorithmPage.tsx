import { useQuery } from '@tanstack/react-query'
import { useSearchParams, Link } from 'react-router-dom'
import { ArrowLeft, ExternalLink } from 'lucide-react'
import { safeContestHref } from '../../../utils/contestLinks'
import PageHeading from '../../../components/PageHeading'
import { listExternalAlgorithms } from '../../../services/externalAlgorithmApi'
import { nextExternalContests } from '../../../services/contestApi'
import { formatContestDuration } from '../../../utils/monthlyCalendar'
import './external-algorithms.css'
// The shared error box (.ctf-state) is the same one the CTF and algorithm lists use.
import '../../ctf/ctf.css'

const PAGE_SIZE = 24
const displayTime = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Seoul' })

export default function ExternalAlgorithmPage() {
  const [params, setParams] = useSearchParams()
  const data = useQuery({ queryKey: ['external-algorithms'], queryFn: listExternalAlgorithms, retry: 1 })
  const contests = useQuery({ queryKey: ['external-contests', 'next-algorithm'], queryFn: () => nextExternalContests(3, 'ALGORITHM'), retry: 1, staleTime: 5 * 60_000 })
  const search = params.get('q') ?? ''
  const band = params.get('band') ?? ''
  const tag = params.get('tag') ?? ''
  const requestedPage = Number(params.get('page'))
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1
  const change = (field: string, value: string) => setParams((current) => {
    const next = new URLSearchParams(current)
    if (value) next.set(field, value)
    else next.delete(field)
    if (field !== 'page') next.delete('page')
    return next
  }, { replace: true })
  const available = data.data?.problems ?? []
  const tags = [...new Set(available.flatMap((problem) => problem.tags))].sort()
  const term = search.trim().toLocaleLowerCase('ko-KR')
  const filtered = available.filter((problem) =>
    (!term || `${problem.name} ${problem.tags.join(' ')}`.toLocaleLowerCase('ko-KR').includes(term)) &&
    (!tag || problem.tags.includes(tag)) &&
    (!band || String(Math.floor(problem.rating / 400) * 400) === band),
  )
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const current = Math.min(page, pages)
  const rows = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)

  return <main className="study-page ex-page external-algorithm"><div className="ex-container">
    <Link className="external-algorithm-back" to="/study/algorithms"><ArrowLeft size={15} aria-hidden="true" /> 알고리즘 문제</Link>
    <header className="external-algorithm-head"><PageHeading>외부 알고리즘 문제</PageHeading>
      <p>Codeforces의 공개 문제를 공식 페이지에서 풀어 보세요.</p>
      {data.data && <p className="external-algorithm-source">
        출처 {data.data.source} · {data.data.updatedAt ? `마지막 수집 ${displayTime.format(new Date(data.data.updatedAt))}` : '기본 문제 목록'}
        {data.data.snapshot && ' · 새 목록 수집 전'}
      </p>}
    </header>
    {contests.data && contests.data.length > 0 && <section className="external-algorithm-contests" aria-label="다가오는 대회" data-testid="upcoming-contests">
      <h2>다가오는 대회</h2>
      <ul>{contests.data.map((contest) => {
        const href = safeContestHref(contest.url)
        const body = <>
          <span><strong>{contest.title}</strong><small>{displayTime.format(new Date(contest.startAt))} KST · {formatContestDuration(contest.startAt, contest.endAt)}</small></span>
          {href && <ExternalLink size={16} aria-hidden="true" />}
        </>
        return <li key={contest.url}>
          {href
            ? <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`${contest.title} 대회 페이지 열기 (새 탭)`}>{body}</a>
            : <div className="external-algorithm-contest-plain">{body}</div>}
        </li>
      })}</ul>
    </section>}
    <div className="external-algorithm-filters">
      <label>문제 검색<input type="search" value={search} onChange={(event) => change('q', event.target.value)} placeholder="제목 또는 태그" /></label>
      <label>평점<select value={band} onChange={(event) => change('band', event.target.value)}><option value="">전체</option>
        {[800, 1200, 1600, 2000, 2400, 2800, 3200].map((rating) => <option key={rating} value={rating}>{rating}–{rating + 399}</option>)}
      </select></label>
      <label>태그<select value={tag} onChange={(event) => change('tag', event.target.value)}><option value="">전체</option>
        {tags.map((value) => <option key={value} value={value}>{value}</option>)}
      </select></label>
    </div>
    {data.isPending && <p role="status">외부 문제 목록을 불러오는 중…</p>}
    {data.isError && <p role="alert" className="ctf-state">외부 문제 목록을 불러오지 못했습니다. <button type="button" onClick={() => void data.refetch()}>다시 시도</button></p>}
    {data.isSuccess && <p role="status" className="external-algorithm-count">{filtered.length}개 문제</p>}
    {data.isSuccess && filtered.length === 0 && <p>조건에 맞는 문제가 없습니다.</p>}
    <ul className="external-algorithm-list">{rows.map((problem) => <li key={problem.id}>
      <a href={problem.url} target="_blank" rel="noopener noreferrer" aria-label={`${problem.name} Codeforces에서 열기 (새 탭)`}>
        <span><strong>{problem.name}</strong><small>{problem.tags.join(' · ')}</small></span>
        <span>{problem.rating}</span><ExternalLink size={16} aria-hidden="true" />
      </a>
    </li>)}</ul>
    {pages > 1 && <nav aria-label="외부 문제 페이지" className="external-algorithm-pages">
      <button type="button" disabled={current === 1} onClick={() => change('page', String(current - 1))}>이전</button>
      <span>{current} / {pages}</span>
      <button type="button" disabled={current === pages} onClick={() => change('page', String(current + 1))}>다음</button>
    </nav>}
  </div></main>
}
