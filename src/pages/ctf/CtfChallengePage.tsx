import { useState, type FormEvent } from 'react'
import { Check, Copy } from 'lucide-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useLocation, useParams } from 'react-router-dom'
import FavoriteButton from '../../components/FavoriteButton'
import { useFavorites } from '../../hooks/useFavorites'
import PageHeading from '../../components/PageHeading'
import MembersGate, { AuthCheckFailed } from '../../components/MembersGate'
import { useAuth } from '../../contexts/useAuth'
import { getCtfChallenge, getCtfProgress, listCtfChallenges, listCtfSolvers, submitCtfFlag, type CtfSummary } from '../../services/ctfApi'
import { JudgeTierBadge } from '../study/exercises/JudgeTierBadge'
import { CTF_CATEGORIES } from './ctfLabels'
import { filterCtf, parseCtfFilters } from './ctfFilter'
import './ctf.css'

function CopyButton({ name, text }: { name: string; text: string }) {
  const [state, setState] = useState<'' | 'done' | 'failed'>('')
  async function copy() {
    try { await navigator.clipboard.writeText(text); setState('done') } catch { setState('failed') }
  }
  return <>
    <button type="button" className="ctf-copy" onClick={() => void copy()} aria-label={`${name} 복사`}>
      {state === 'done' ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}<span>복사</span>
    </button>
    <span role="status" className="ctf-copy-status">{state === 'done' ? '복사했습니다' : state === 'failed' ? '복사하지 못했습니다' : ''}</span>
  </>
}

const SOLVERS_SHOWN = 10
const solvedDate = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'short', day: 'numeric' })

/** Club members who solved the challenge, first solver first. The server sends at most 100 names. */
function Solvers({ id, studentId, total }: { id: string; studentId: string; total: number }) {
  const solvers = useQuery({ queryKey: ['ctf', 'solvers', studentId, id], queryFn: () => listCtfSolvers(id) })
  const [expanded, setExpanded] = useState(false)
  const list = solvers.data ?? []
  // The catalog count can be up to a refetch behind the list fetched just now.
  const count = Math.max(total, list.length)
  return <section className="ctf-solvers" aria-labelledby="ctf-solvers-h">
    <h3 id="ctf-solvers-h">푼 사람 <small>{count}명</small></h3>
    {solvers.isPending && <p role="status">불러오는 중…</p>}
    {solvers.isError && <p role="alert">목록을 불러오지 못했습니다. <button type="button" onClick={() => void solvers.refetch()}>다시 시도</button></p>}
    {solvers.isSuccess && list.length === 0 && <p>아직 푼 사람이 없어요. 첫 해결자가 되어 보세요.</p>}
    {list.length > 0 && <ol>{(expanded ? list : list.slice(0, SOLVERS_SHOWN)).map((solver, index) => {
      const at = new Date(solver.solvedAt)
      return <li key={`${index}:${solver.name}`}>
        <span className="ctf-solver-rank">{index === 0 ? '첫 해결' : `${index + 1}`}</span>
        <span className="ctf-solver-name">{solver.name}</span>
        {Number.isFinite(at.getTime()) && <time dateTime={solver.solvedAt}>{solvedDate.format(at)}</time>}
      </li>
    })}</ol>}
    {list.length > SOLVERS_SHOWN && <button type="button" className="ctf-solvers-more" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>
      {expanded ? '접기' : list.length < count ? `먼저 푼 ${list.length}명 보기` : `${list.length}명 모두 보기`}</button>}
  </section>
}

function MemberChallenge({ id, studentId, catalog, search }: { id: string; studentId: string; catalog: CtfSummary[]; search: string }) {
  const favorites = useFavorites('ctf', studentId)
  const client = useQueryClient()
  const detail = useQuery({ queryKey: ['ctf', 'challenge', studentId, id], queryFn: () => getCtfChallenge(id), retry: false })
  const progressKey = ['ctf', 'progress', studentId]
  const progress = useQuery({ queryKey: progressKey, queryFn: getCtfProgress })
  const [flag, setFlag] = useState('')
  const [pending, setPending] = useState(false)
  const [feedback, setFeedback] = useState('')
  const solvedIds = new Set(progress.data?.solvedIds ?? [])
  const solved = solvedIds.has(id)
  const current = catalog.find((item) => item.id === id)
  const filtered = filterCtf(catalog, parseCtfFilters(new URLSearchParams(search), true), solvedIds, favorites.ids)
  // Solving or unstarring the open challenge drops it from a status filter: step through the whole catalog then.
  const order = filtered.some((item) => item.id === id) ? filtered : filterCtf(catalog, parseCtfFilters(new URLSearchParams(), true), solvedIds, favorites.ids)
  const at = order.findIndex((item) => item.id === id)
  const prev = at > 0 ? order[at - 1] : undefined
  const next = at >= 0 ? order[at + 1] : undefined
  const related = catalog.filter((item) => item.category === current?.category && item.id !== id)
    .sort((a, b) => Number(solvedIds.has(a.id)) - Number(solvedIds.has(b.id)) || Math.abs(a.tier - (current?.tier ?? 0)) - Math.abs(b.tier - (current?.tier ?? 0)) || a.id.localeCompare(b.id)).slice(0, 5)
  const open = (item: CtfSummary) => `/study/ctf/${encodeURIComponent(item.id)}${search}`

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || !flag.trim()) return
    setPending(true)
    setFeedback('')
    try {
      const result = await submitCtfFlag(id, flag.trim())
      if (result.correct) {
        setFeedback(result.firstSolve ? '정답입니다. 첫 해결 기록을 저장했습니다.' : '정답입니다. 이미 해결한 문제예요.')
        setFlag('')
        await client.invalidateQueries({ queryKey: progressKey })
        await client.invalidateQueries({ queryKey: ['ctf', 'challenges'] })
        await client.invalidateQueries({ queryKey: ['ctf', 'solvers', studentId, id] })
      } else {
        setFeedback('플래그가 맞지 않습니다. 자료의 단서를 다시 확인해 보세요.')
      }
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : '제출에 실패했습니다. 다시 시도해 주세요.')
    } finally {
      setPending(false)
    }
  }

  if (detail.isPending) return <p role="status" className="ctf-state">문제 자료를 불러오는 중…</p>
  if (detail.isError) return <p role="alert" className="ctf-state">문제 자료를 불러오지 못했습니다. <button type="button" onClick={() => void detail.refetch()}>다시 시도</button></p>

  return <div className="ctf-detail-grid">
    <article className="ctf-brief">
      <h2>상황</h2>
      <p className="ctf-briefing">{detail.data.briefing}</p>
      <h2>분석할 자료</h2>
      <div className="ctf-artifacts">{detail.data.artifacts.map((artifact) => <section key={artifact.name} className="ctf-artifact" aria-label={`${artifact.name} 자료`}>
        <div className="ctf-artifact-head"><h3>{artifact.name}</h3><CopyButton name={artifact.name} text={artifact.content} /></div>
        <pre tabIndex={0}>{artifact.content}</pre>
      </section>)}</div>
      <details className="ctf-hint"><summary>힌트 보기</summary><p>{detail.data.hint}</p></details>
    </article>
    <aside className="ctf-answer">
      <div className="ctf-answer-head"><h2>플래그 제출</h2>
        {current && <FavoriteButton label={current.title} active={favorites.has(id)} onToggle={() => favorites.toggle(id)} />}</div>
      <p>{detail.data.flagFormat}</p>
      {progress.isError && <p role="alert">해결 기록을 불러오지 못했습니다. <button type="button" onClick={() => void progress.refetch()}>다시 시도</button></p>}
      {solved && <p className="ctf-solved" role="status">✓ 해결한 문제</p>}
      <form onSubmit={(event) => void submit(event)}>
        <label htmlFor="ctf-flag">찾은 플래그</label>
        <input id="ctf-flag" name="flag" type="text" autoComplete="off" autoCapitalize="off" spellCheck={false}
          maxLength={90} value={flag} onChange={(event) => setFlag(event.target.value)} placeholder="COMS{...}" />
        <button type="submit" disabled={pending || !flag.trim()}>{pending ? '확인 중…' : '제출하고 확인'}</button>
      </form>
      <p className="ctf-solver-note">맞히면 이름과 해결 날짜가 동아리원에게 보이는 '푼 사람' 목록에 올라가요.</p>
      {feedback && <p role="status" className="ctf-feedback">{feedback}</p>}
      <Solvers id={id} studentId={studentId} total={current?.solvedCount ?? 0} />
      <nav className="ctf-step" aria-label="이전·다음 문제">
        {prev ? <Link to={open(prev)} rel="prev"><small>← 이전 문제</small><span>{prev.title}</span></Link> : <span className="ctf-step-off" aria-hidden="true" />}
        {next ? <Link to={open(next)} rel="next"><small>다음 문제 →</small><span>{next.title}</span></Link> : <span className="ctf-step-off" aria-hidden="true" />}
      </nav>
      {related.length > 0 && <section className="ctf-related" aria-labelledby="ctf-related-h">
        <h3 id="ctf-related-h">같은 분야 다른 문제</h3>
        <ul>{related.map((item) => <li key={item.id}><Link to={open(item)}>{item.title}</Link><small>{solvedIds.has(item.id) ? '✓ ' : ''}<JudgeTierBadge problem={{ level: 1, difficultyTier: item.tier ?? 0 }} /></small></li>)}</ul>
      </section>}
    </aside>
  </div>
}

export default function CtfChallengePage() {
  const { id = '' } = useParams()
  const location = useLocation()
  const { user, loading, authError } = useAuth()
  const catalog = useQuery({ queryKey: ['ctf', 'challenges'], queryFn: listCtfChallenges })
  const summary = catalog.data?.find((item) => item.id === id)
  return <main className="ctf-page"><div className="ctf-shell">
    <Link to={`/study/ctf${location.search}`} className="ctf-back">← CTF 문제실</Link>
    {catalog.isPending && <p role="status" className="ctf-state">문제를 불러오는 중…</p>}
    {catalog.isError && <p role="alert" className="ctf-state">문제를 불러오지 못했습니다. <button type="button" onClick={() => void catalog.refetch()}>다시 시도</button></p>}
    {catalog.isSuccess && !summary && <div className="ctf-state"><PageHeading>문제를 찾을 수 없어요</PageHeading><Link to={`/study/ctf${location.search}`}>목록으로 돌아가기</Link></div>}
    {summary && <>
      <header className="ctf-detail-head"><div className="ctf-card-meta"><JudgeTierBadge problem={{ level: 1, difficultyTier: summary.tier ?? 0 }} /><span>{CTF_CATEGORIES[summary.category]}</span><span>{summary.points}점</span><span>{summary.solvedCount}명 해결</span></div>
        <PageHeading>{summary.title}</PageHeading><p>{summary.summary}</p></header>
      {loading ? <p role="status" className="ctf-state">회원 상태를 확인하는 중…</p>
        : user ? <MemberChallenge key={`${user.studentId}:${id}`} id={id} studentId={String(user.studentId)} catalog={catalog.data ?? []} search={location.search} />
          : authError ? <AuthCheckFailed /> : <MembersGate heading="h2" title="문제 자료는 동아리원만 볼 수 있어요">로그인하면 자료를 분석하고 플래그를 제출할 수 있어요.</MembersGate>}
    </>}
  </div></main>
}
