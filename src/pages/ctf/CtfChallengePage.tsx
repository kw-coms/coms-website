import { useEffect, useState, type FormEvent } from 'react'
import { Check, Copy } from 'lucide-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, Navigate, useLocation, useParams } from 'react-router-dom'
import FavoriteButton from '../../components/FavoriteButton'
import { useFavorites } from '../../hooks/useFavorites'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import PageHeading from '../../components/PageHeading'
import MembersGate, { AuthCheckFailed } from '../../components/MembersGate'
import { useAuth } from '../../contexts/useAuth'
import { deleteCtfReview, getCtfChallenge, getCtfProgress, getCtfVote, listCtfChallenges, listCtfReviews, listCtfSolvers, postCtfReview, putCtfVote, submitCtfFlag, type CtfSummary } from '../../services/ctfApi'
import { JudgeTierBadge } from '../study/exercises/JudgeTierBadge'
import ClubVote from '../study/exercises/ClubVote'
import ClubReviews from '../study/exercises/ClubReviews'
import ProblemReport from '../study/exercises/ProblemReport'
import { CTF_CATEGORIES, CTF_CATEGORY_GUIDES } from './ctfLabels'
import { CTF_MAX_TIER, ctfPath, ctfTierFamily, ctfVoted, filterCtf, parseCtfFilters } from './ctfFilter'
import '../study/study.css'
import '../study/exercises/exercises.css'
import '../study/exercises/problem-workspace.css'
import '../study/exercises/judge-submissions.css'
import '../study/exercises/judge-workspace.css'
import './ctf.css'

function CopyButton({ name, text }: { name: string; text: string }) {
  const [state, setState] = useState<'' | 'done' | 'failed'>('')
  // The check mark and the status text go back after a moment.
  useEffect(() => {
    if (!state) return undefined
    const timer = window.setTimeout(() => setState(''), 2000)
    return () => window.clearTimeout(timer)
  }, [state])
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

type CtfView = 'problem' | 'solvers' | 'reviews'
const SOLVERS_SHOWN = 10
const solvedDate = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'short', day: 'numeric' })

/** Club members who solved the challenge, first solver first. The server sends at most 100 names. */
function Solvers({ id, studentId, total }: { id: string; studentId: string; total: number }) {
  const solvers = useQuery({ queryKey: ['ctf', 'solvers', studentId, id], queryFn: () => listCtfSolvers(id) })
  const [expanded, setExpanded] = useState(false)
  const list = solvers.data ?? []
  // The catalog count can be up to a refetch behind the list fetched just now.
  const count = Math.max(total, list.length)
  return <section className="judge-solvers ctf-solvers" aria-labelledby="ctf-solvers-h">
    <div className="judge-solvers-head">
      <h2 id="ctf-solvers-h">푼 사람</h2>
      <p className="judge-solvers-total"><strong>{count}</strong>명</p>
    </div>
    {solvers.isPending && <p role="status">불러오는 중…</p>}
    {solvers.isError && <p role="alert">목록을 불러오지 못했습니다. <button type="button" onClick={() => void solvers.refetch()}>다시 시도</button></p>}
    {solvers.isSuccess && list.length === 0 && <p>아직 푼 사람이 없어요. 첫 해결자가 되어 보세요.</p>}
    {list.length > 0 && <ol className="judge-solver-list">{(expanded ? list : list.slice(0, SOLVERS_SHOWN)).map((solver, index) => {
      // The server sends its local time (KST) without a zone: read it as KST, show it in KST, whatever the browser's zone.
      const kst = /[zZ]|[+-]\d\d:?\d\d$/.test(solver.solvedAt) ? solver.solvedAt : `${solver.solvedAt.replace(/(\.\d{3})\d+/, '$1')}+09:00`
      const at = new Date(kst)
      return <li key={`${index}:${solver.name}`} data-first={index === 0 || undefined}>
        <span className="judge-solver-rank">{index + 1}</span>
        <span className="judge-solver-name">{solver.name}</span>
        {index === 0 && <span className="judge-solver-first">첫 해결</span>}
        {Number.isFinite(at.getTime()) && <time dateTime={kst}>{solvedDate.format(at)}</time>}
      </li>
    })}</ol>}
    {list.length > SOLVERS_SHOWN && <button type="button" className="judge-solvers-more" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>
      {expanded ? '접기' : list.length < count ? `먼저 푼 ${list.length}명 보기` : `${list.length}명 모두 보기`}</button>}
  </section>
}

function MemberChallenge({ id, studentId, catalog, search, view, favorites }: { id: string; studentId: string; catalog: CtfSummary[]; search: string; view: CtfView; favorites: ReturnType<typeof useFavorites> }) {
  const client = useQueryClient()
  const detail = useQuery({ queryKey: ['ctf', 'challenge', studentId, id], queryFn: () => getCtfChallenge(id), retry: false })
  const progressKey = ['ctf', 'progress', studentId]
  const progress = useQuery({ queryKey: progressKey, queryFn: getCtfProgress })
  const [flag, setFlag] = useState('')
  const [pending, setPending] = useState(false)
  const [feedback, setFeedback] = useState('')
  const solvedIds = new Set(progress.data?.solvedIds ?? [])
  const flagPrefix = detail.data?.flagFormat.match(/^[A-Za-z0-9_]+\{/)?.[0] ?? 'COMS{'
  const badFormat = flag.trim() !== '' && !(flag.trim().startsWith(flagPrefix) && flag.trim().endsWith('}'))
  const solved = solvedIds.has(id)
  const current = catalog.find((item) => item.id === id)
  const parsed = parseCtfFilters(new URLSearchParams(search), true)
  const filtered = filterCtf(catalog, parsed, solvedIds, favorites.ids)
  // Solving, unstarring or a vote that moves the tier drops the open challenge from a status, favorites or tier filter: keep the rest of the filters.
  const stays = filtered.some((item) => item.id === id)
  // The tier filter goes only when the open challenge no longer belongs to the chosen tier family.
  const dropTier = Boolean(parsed.tier) && (!current || ctfTierFamily(current) !== parsed.tier)
  const order = stays ? filtered : filterCtf(catalog, { ...parsed, status: '', favorites: false, tier: dropTier ? '' : parsed.tier }, solvedIds, favorites.ids)
  const linkSearch = (() => {
    if (stays) return search
    const next = new URLSearchParams(search)
    next.delete('status')
    next.delete('fav')
    if (dropTier) next.delete('tier')
    return next.size ? `?${next}` : ''
  })()
  const at = order.findIndex((item) => item.id === id)
  const prev = at > 0 ? order[at - 1] : undefined
  const next = at >= 0 ? order[at + 1] : undefined
  const related = catalog.filter((item) => item.category === current?.category && item.id !== id)
    .sort((a, b) => Number(solvedIds.has(a.id)) - Number(solvedIds.has(b.id)) || Math.abs(a.tier - (current?.tier ?? 0)) - Math.abs(b.tier - (current?.tier ?? 0)) || a.id.localeCompare(b.id)).slice(0, 5)
  const open = (item: CtfSummary) => ctfPath(item, linkSearch)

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

  const tabs: [string, string, CtfView][] = [['', '문제', 'problem'], ['/solvers', '푼 사람', 'solvers'], ['/reviews', '후기', 'reviews']]
  const here = current ? ctfPath(current) : ''
  const vote = <ClubVote maxTier={CTF_MAX_TIER} adapter={{
    key: `${id}:${solved}`,
    load: (signal) => getCtfVote(id, signal),
    save: (tier) => putCtfVote(id, tier),
    // The catalog badge uses the median once enough members voted; drop a list request that may have read the old votes.
    onSaved: () => void client.cancelQueries({ queryKey: ['ctf', 'challenges'] }).then(() => client.invalidateQueries({ queryKey: ['ctf', 'challenges'] })),
  }} />
  const left = view === 'solvers' ? <Solvers id={id} studentId={studentId} total={current?.solvedCount ?? 0} />
    : view === 'reviews' ? <ClubReviews adapter={{
      key: ['ctf', 'reviews', studentId, id, solved],
      list: (signal) => listCtfReviews(id, signal),
      post: (content) => postCtfReview(id, content),
      remove: (commentId) => deleteCtfReview(id, commentId),
    }} />
    : detail.isPending ? <p role="status" className="ctf-state">문제 자료를 불러오는 중…</p>
      : detail.isError ? <p role="alert" className="ctf-state">문제 자료를 불러오지 못했습니다. <button type="button" onClick={() => void detail.refetch()}>다시 시도</button></p>
        : <article className="ctf-brief">
          <h2>상황</h2>
          <p className="ctf-briefing">{detail.data.briefing}</p>
          <h2>분석할 자료</h2>
          <div className="ctf-artifacts">{detail.data.artifacts.map((artifact) => <section key={artifact.name} className="ctf-artifact" aria-label={`${artifact.name} 자료`}>
            <div className="ctf-artifact-head"><h3>{artifact.name}</h3><CopyButton name={artifact.name} text={artifact.content} /></div>
            <pre tabIndex={0}>{artifact.content}</pre>
          </section>)}</div>
          <details className="ctf-hint"><summary>힌트 보기</summary><p>{detail.data.hint}</p></details>
          {vote}
        </article>

  return <div className="judge-ws ctf-ws">
    <nav className="judge-tabs" aria-label="문제 메뉴">
      {tabs.map(([suffix, label, target]) => <Link key={label} to={`${here}${suffix}${search}`} aria-current={target === view ? 'page' : undefined}>{label}</Link>)}
    </nav>
    <div className="judge-left">{left}</div>
    <aside className="judge-right ctf-answer" aria-label="플래그 제출">
      <h2>플래그 제출</h2>
      {detail.isSuccess && <>
        <p>{detail.data.flagFormat}</p>
        {progress.isError && <p role="alert">해결 기록을 불러오지 못했습니다. <button type="button" onClick={() => void progress.refetch()}>다시 시도</button></p>}
        {solved && <p className="ctf-solved" role="status">✓ 해결한 문제</p>}
        <form onSubmit={(event) => void submit(event)}>
          <label htmlFor="ctf-flag">찾은 플래그</label>
          <input id="ctf-flag" name="flag" type="text" autoComplete="off" autoCapitalize="off" spellCheck={false}
            maxLength={90} value={flag} onChange={(event) => setFlag(event.target.value)} placeholder="COMS{...}" aria-describedby={badFormat ? 'ctf-flag-format' : undefined} />
          {badFormat && <p id="ctf-flag-format" className="ctf-feedback">{`플래그 형식은 ${flagPrefix}...}예요.`}</p>}
          <button type="submit" disabled={pending || !flag.trim()}>{pending ? '확인 중…' : '제출하고 확인'}</button>
        </form>
        <p className="ctf-solver-note">맞히면 이름과 해결 날짜가 동아리원에게 보이는 '푼 사람' 목록에 올라가요.</p>
        {feedback && <p role="status" className="ctf-feedback">{feedback}</p>}
      </>}
      <nav className="ctf-step" aria-label="이전·다음 문제">
        {prev ? <Link to={open(prev)} rel="prev"><small>← 이전 문제</small><span>{prev.title}</span></Link> : <span className="ctf-step-off" aria-hidden="true" />}
        {next ? <Link to={open(next)} rel="next"><small>다음 문제 →</small><span>{next.title}</span></Link> : <span className="ctf-step-off" aria-hidden="true" />}
      </nav>
      {related.length > 0 && <section className="ctf-related" aria-labelledby="ctf-related-h">
        <h3 id="ctf-related-h">같은 분야 다른 문제</h3>
        <ul>{related.map((item) => <li key={item.id}><Link to={open(item)}>{item.title}</Link><small>{solvedIds.has(item.id) ? '✓ ' : ''}<JudgeTierBadge problem={{ level: 1, difficultyTier: item.tier ?? 0 }} stats={ctfVoted(item)} /></small></li>)}</ul>
      </section>}
    </aside>
  </div>
}

export default function CtfChallengePage() {
  const { ref = '', view } = useParams()
  const location = useLocation()
  const { user, loading, authError } = useAuth()
  const favorites = useFavorites('ctf', user ? String(user.studentId) : null)
  const catalog = useQuery({ queryKey: ['ctf', 'challenges'], queryFn: listCtfChallenges })
  // `ref` is the challenge number, or the old string id.
  const summary = (/^\d+$/.test(ref) ? catalog.data?.find((item) => item.number === Number(ref)) : undefined) ?? catalog.data?.find((item) => item.id === ref)
  const tab: CtfView = view === 'solvers' || view === 'reviews' ? view : 'problem'
  useDocumentTitle(summary?.title)
  if (summary && summary.number !== undefined && ref !== String(summary.number)) {
    return <Navigate replace to={`${ctfPath(summary)}${tab === 'problem' ? '' : `/${tab}`}${location.search}`} />
  }
  const listLink = `/study/ctf${location.search}`
  const state = catalog.isPending ? <p role="status" className="ctf-state">문제를 불러오는 중…</p>
    : catalog.isError ? <p role="alert" className="ctf-state">문제를 불러오지 못했습니다. <button type="button" onClick={() => void catalog.refetch()}>다시 시도</button></p>
      : !summary ? <div className="ctf-state"><PageHeading>문제를 찾을 수 없어요</PageHeading><Link to={listLink}>목록으로 돌아가기</Link></div>
        : loading ? <p role="status" className="ctf-state">회원 상태를 확인하는 중…</p>
          : user ? null
            : authError ? <AuthCheckFailed /> : <MembersGate heading="h2" title="문제 자료는 동아리원만 볼 수 있어요">로그인하면 자료를 분석하고 플래그를 제출할 수 있어요.</MembersGate>
  return <main className="study-page ex-page judge-problem ctf-problem" data-split data-view={tab}>
    <header className="judge-ws-head">
      <nav className="ex-back"><Link to={listLink} className="ctf-back">← CTF 문제실</Link></nav>
      {summary && <div className="judge-ws-id">
        {summary.number !== undefined && <p className="ex-eyebrow">문제 {summary.number}번</p>}
        <div className="judge-title-row"><PageHeading>{summary.title}</PageHeading>
          {favorites.enabled && <FavoriteButton label={summary.title} active={favorites.has(summary.id)} onToggle={() => favorites.toggle(summary.id)} />}
          {user && summary.number !== undefined && <ProblemReport key={summary.id} label={`CTF ${summary.number}번 ${summary.title}`} />}</div>
        <div className="ex-meta"><JudgeTierBadge problem={{ level: 1, difficultyTier: summary.tier ?? 0 }} stats={ctfVoted(summary)} /><span>{CTF_CATEGORIES[summary.category]}</span><span>{summary.points}점</span><span>{summary.solvedCount}명 해결</span></div>
        <p className="ctf-summary">{summary.summary}{CTF_CATEGORY_GUIDES[summary.category].lesson && <> <Link to={CTF_CATEGORY_GUIDES[summary.category].lesson!} className="underline">관련 강의</Link></>}</p>
      </div>}
    </header>
    {state && <div className="ctf-state-wrap">{state}</div>}
    {summary && user && !loading && <MemberChallenge key={`${user.studentId}:${summary.id}`} id={summary.id} studentId={String(user.studentId)} catalog={catalog.data ?? []} search={location.search} view={tab} favorites={favorites} />}
  </main>
}
