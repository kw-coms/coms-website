import { useState, type FormEvent, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, Navigate, useLocation, useParams } from 'react-router-dom'
import FavoriteButton from '../../components/FavoriteButton'
import { useFavorites } from '../../hooks/useFavorites'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import NotFoundPage from '../../components/NotFoundPage'
import PageHeading from '../../components/PageHeading'
import MemberLink from '../../components/MemberLink'
import MembersGate, { AuthCheckFailed } from '../../components/MembersGate'
import { useAuth } from '../../contexts/useAuth'
import { Check } from 'lucide-react'
import { deleteCtfReview, downloadCtfFile, getCtfChallenge, getCtfProgress, getCtfVote, listCtfChallenges, listCtfReviews, listCtfSolvers, postCtfReview, putCtfVote, submitCtfFlag, type CtfDetail, type CtfSolver, type CtfSummary } from '../../services/ctfApi'
import { JudgeTierBadge } from '../study/exercises/JudgeTierBadge'
import ProblemHeader from '../study/exercises/ProblemHeader'
import ProblemStepNav from '../study/exercises/ProblemStepNav'
import ProblemAttachments from '../../components/ProblemAttachments'
import ClubVote from '../study/exercises/ClubVote'
import ClubReviews from '../study/exercises/ClubReviews'
import ProblemHelp from '../study/exercises/ProblemHelp'
import { MiniMarkdown } from '../study/exercises/markdown'
import ProblemReport from '../study/exercises/ProblemReport'
import RelatedChapters from '../study/RelatedChapters'
import CtfLabPanel from './CtfLabPanel'
import { validLabId } from './ctfLabs'
import { CTF_CATEGORIES, CTF_CATEGORY_GUIDES } from './ctfLabels'
import { parseServerTime, relativeTime } from './ctfTime'
import { CTF_MAX_TIER, ctfPath, ctfTierFamily, ctfVoted, filterCtf, parseCtfFilters } from './ctfFilter'
import '../study/study.css'
import '../study/exercises/exercises.css'
import '../study/exercises/judge-submissions.css'
import '../study/exercises/judge-workspace.css'
import '../study/exercises/problem-page.css'
import './ctf.css'

type CtfView = 'problem' | 'questions' | 'writeup' | 'solvers' | 'reviews'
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
      const { at, iso } = parseServerTime(solver.solvedAt)
      return <li key={`${index}:${solver.name}`} data-first={index === 0 || undefined}>
        <span className="judge-solver-rank">{index + 1}</span>
        <span className="judge-solver-name"><MemberLink profileId={solver.profileId} name={solver.name} generation={solver.generation} dense /></span>
        {index === 0 && <span className="judge-solver-first">첫 해결</span>}
        {Number.isFinite(at.getTime()) && <time dateTime={iso}>{solvedDate.format(at)}</time>}
      </li>
    })}</ol>}
    {list.length > SOLVERS_SHOWN && <button type="button" className="judge-solvers-more" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>
      {expanded ? '접기' : list.length < count ? `먼저 푼 ${list.length}명 보기` : `${list.length}명 모두 보기`}</button>}
  </section>
}

function RailSolver({ solver }: { solver: CtfSolver }) {
  const { at, iso } = parseServerTime(solver.solvedAt)
  return <><span><MemberLink profileId={solver.profileId} name={solver.name} generation={solver.generation} dense /></span>{Number.isFinite(at.getTime()) && <time dateTime={iso} title={solvedDate.format(at)}>{relativeTime(at)}</time>}</>
}

/** Dreamhack-style facts beside the statement: who made it, who solved it first and lately, and where the member stands. */
function InfoRail({ summary, detail, solved, children }: { summary: CtfSummary; detail?: CtfDetail; solved: boolean; children?: ReactNode }) {
  const published = detail?.publishedAt ? parseServerTime(`${detail.publishedAt}T00:00:00`) : undefined
  const recent = detail?.recentSolvers ?? []
  return <aside className="pj-rail ctf-info" aria-label="문제 정보">
    <dl className="pj-facts ctf-facts">
      <div><dt>분야</dt><dd>{CTF_CATEGORIES[summary.category]}</dd></div>
      <div><dt>난이도</dt><dd><JudgeTierBadge problem={{ level: 1, difficultyTier: summary.tier ?? 0 }} stats={ctfVoted(summary)} /></dd></div>
      <div><dt>푼 사람</dt><dd>{summary.solvedCount}명</dd></div>
      {detail && <div><dt>출제</dt><dd>{detail.author ?? "COM's 운영진"}</dd></div>}
      {detail?.source && <div><dt>출처</dt><dd>{detail.sourceUrl ? <a href={detail.sourceUrl} target="_blank" rel="noopener noreferrer">{detail.source}<span className="sr-only"> (새 탭)</span></a> : detail.source}</dd></div>}
      {published && Number.isFinite(published.at.getTime()) && <div><dt>출제일</dt><dd><time dateTime={detail?.publishedAt}>{solvedDate.format(published.at)}</time></dd></div>}
      <div><dt>내 상태</dt><dd data-solved={solved || undefined} role={solved ? 'status' : undefined}>{solved ? <><Check size={16} aria-hidden="true" />해결</> : '미해결'}</dd></div>
    </dl>
    {detail && <section className="ctf-people" aria-labelledby="ctf-first-blood">
      <h2 id="ctf-first-blood">First Blood</h2>
      {detail.firstBlood ? <p className="ctf-person"><RailSolver solver={detail.firstBlood} /></p> : <p className="ctf-empty">아직 아무도 못 풀었어요. 첫 해결자가 되어 보세요.</p>}
    </section>}
    {recent.length > 0 && <section className="ctf-people" aria-labelledby="ctf-recent">
      <h2 id="ctf-recent">최근 푼 사람</h2>
      <ol>{recent.map((solver, index) => <li key={`${index}:${solver.name}`} className="ctf-person"><RailSolver solver={solver} /></li>)}</ol>
    </section>}
    {children}
  </aside>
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
        // The detail carries the write-up and the rail's solvers, both of which this solve has just changed.
        await client.invalidateQueries({ queryKey: ['ctf', 'challenge', studentId, id] })
      } else {
        setFeedback('플래그가 맞지 않습니다. 자료의 단서를 다시 확인해 보세요.')
      }
    } catch (error) {
      // The answer may have been recorded before the connection failed: read the solved list again.
      void client.invalidateQueries({ queryKey: progressKey })
      setFeedback(error instanceof Error ? error.message : '제출에 실패했습니다. 다시 시도해 주세요.')
    } finally {
      setPending(false)
    }
  }

  const here = current ? ctfPath(current) : ''
  const vote = <ClubVote key={id} maxTier={CTF_MAX_TIER} adapter={{
    key: `${id}:${solved}`,
    load: (signal) => getCtfVote(id, signal),
    save: (tier) => putCtfVote(id, tier),
    // The catalog badge uses the median once enough members voted; drop a list request that may have read the old votes.
    onSaved: () => void client.cancelQueries({ queryKey: ['ctf', 'challenges'] }).then(() => client.invalidateQueries({ queryKey: ['ctf', 'challenges'] })),
  }} />
  const labId = validLabId(detail.data?.labId) ? detail.data.labId : undefined
  const lesson = current ? CTF_CATEGORY_GUIDES[current.category].lesson : undefined
  const serverFiles = detail.data?.attachments ?? []
  // A server file wins a name clash: it is the real file, and one list key per name.
  const files = detail.data ? [
    ...serverFiles,
    ...detail.data.artifacts.filter((artifact) => !serverFiles.some((file) => file.name === artifact.name))
      .map((artifact) => ({ name: artifact.name, size: new Blob([artifact.content]).size, preview: artifact.content })),
  ] : []
  const statement = detail.isPending ? <p role="status" className="ctf-state">문제 자료를 불러오는 중…</p>
    : detail.isError ? <p role="alert" className="ctf-state">문제 자료를 불러오지 못했습니다. <button type="button" onClick={() => void detail.refetch()}>다시 시도</button></p>
      : <article className="pj-statement ctf-brief">
        <section><h2>상황</h2><p className="ctf-briefing">{detail.data.briefing}</p></section>
        <section><h2>분석할 자료</h2>
          {labId && <CtfLabPanel key={`${studentId}:${labId}`} labId={labId} owner={studentId} challengeRef={current?.number ?? id} />}
          {files.length > 0 ? <ProblemAttachments
            files={files}
            fetchFile={(name) => {
              if (serverFiles.some((file) => file.name === name)) return downloadCtfFile(id, name)
              // Text clues ship inside the problem, so they download without another request.
              const text = detail.data.artifacts.find((artifact) => artifact.name === name)
              return Promise.resolve(new Blob([text?.content ?? ''], { type: 'text/plain;charset=utf-8' }))
            }} />
            // No file and no lab: a lab challenge while labs are off.
            : !labId && <p className="ctf-empty">실습 환경이 준비되면 여기에서 시작할 수 있어요.</p>}
        </section>
        <details className="ctf-hint"><summary>힌트 보기</summary><p>{detail.data.hint}</p><Link to={`${here}/questions${search}`}>동아리원에게 질문하기</Link></details>
      </article>
  // Nothing to submit to until the challenge has loaded: no heading without a form.
  const flagForm = detail.isSuccess && <section className="ctf-flag" aria-labelledby="ctf-flag-h">
    <h2 id="ctf-flag-h">플래그 제출</h2>
    <p className="ctf-format">{detail.data.flagFormat}</p>
    {progress.isError && <p role="alert">해결 기록을 불러오지 못했습니다. <button type="button" onClick={() => void progress.refetch()}>다시 시도</button></p>}
    <form onSubmit={(event) => void submit(event)}>
      <label htmlFor="ctf-flag">찾은 플래그</label>
      <input id="ctf-flag" name="flag" type="text" autoComplete="off" autoCapitalize="off" spellCheck={false}
        maxLength={90} value={flag} onChange={(event) => setFlag(event.target.value)} placeholder="COMS{...}" aria-describedby={badFormat ? 'ctf-flag-format' : undefined} />
      {badFormat && <p id="ctf-flag-format" className="ctf-feedback">{`플래그 형식은 ${flagPrefix}...}예요.`}</p>}
      <button type="submit" className="ui-btn ui-btn--primary ui-btn--block" disabled={pending || !flag.trim()}>{pending ? '확인 중…' : '제출하고 확인'}</button>
    </form>
    {feedback && <p role="status" className="ctf-feedback">{feedback}</p>}
    <p className="ctf-solver-note">맞히면 이름과 해결 날짜가 동아리원에게 보이는 '푼 사람' 목록에 올라가요.</p>
  </section>
  const rail = current && <InfoRail summary={current} detail={detail.data} solved={solved}>
    <ProblemStepNav prev={prev && { to: open(prev), title: prev.title }} next={next && { to: open(next), title: next.title }} />
    {vote}
    {lesson && <p className="pj-lesson"><Link to={lesson}>관련 학습: {CTF_CATEGORIES[current.category]}</Link></p>}
  </InfoRail>
  const writeup = <section className="ctf-writeup" aria-labelledby="ctf-writeup-h">
    <h2 id="ctf-writeup-h">풀이</h2>
    {!solved ? <p>문제를 해결하면 풀이가 열려요. 막혔다면 <Link to={`${here}${search}`}>문제 화면의 힌트</Link>를 먼저 확인해 보세요.</p>
      : detail.data?.explanation ? <div className="ctf-explanation"><MiniMarkdown text={detail.data.explanation} /></div>
        : <p>아직 등록된 풀이가 없어요.</p>}
    <p className="ctf-solver-note">푼 소감은 '후기' 탭에서 남길 수 있어요.</p>
  </section>
  const main = view === 'questions' ? (current?.number === undefined ? <p className="ctf-state">질문을 열 수 없어요.</p> : <ProblemHelp kind="ctf" number={current.number} title={current.title} hints={[]} />)
    : view === 'writeup' ? writeup
      : view === 'solvers' ? <Solvers id={id} studentId={studentId} total={current?.solvedCount ?? 0} />
    : view === 'reviews' ? <ClubReviews adapter={{
      key: ['ctf', 'reviews', studentId, id, solved],
      list: (signal) => listCtfReviews(id, signal),
      post: (content) => postCtfReview(id, content),
      remove: (commentId) => deleteCtfReview(id, commentId),
    }} />
      : <>{statement}{flagForm}</>

  return <div className="pj-body" data-view={view}>
    <div className="pj-main coms-page-enter" key={view}>{main}</div>
    {rail}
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
  const tab: CtfView = view === 'questions' || view === 'writeup' || view === 'solvers' || view === 'reviews' ? view : 'problem'
  useDocumentTitle(summary?.title)
  if (view !== undefined && tab === 'problem') return <NotFoundPage />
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
  const tabs: [string, string, CtfView][] = [['', '문제', 'problem'], ['/questions', '질문', 'questions'], ['/writeup', '풀이', 'writeup'], ['/solvers', '푼 사람', 'solvers'], ['/reviews', '후기', 'reviews']]
  return <main className="study-page ex-page pj ctf-problem" data-view={tab} data-pid={summary?.number} data-lang="flag">
    {summary ? <ProblemHeader backTo={listLink} backLabel="CTF 문제실" number={summary.number} title={summary.title} family={ctfTierFamily(summary)}
      badge={<JudgeTierBadge problem={{ level: 1, difficultyTier: summary.tier ?? 0 }} stats={ctfVoted(summary)} />}
      chips={[CTF_CATEGORIES[summary.category]]} facts={[`${summary.solvedCount}명 해결`]}
      actions={<>{favorites.enabled && <FavoriteButton label={summary.title} active={favorites.has(summary.id)} onToggle={() => favorites.toggle(summary.id)} />}
        {user && summary.number !== undefined && <ProblemReport key={summary.id} label={`CTF ${summary.number}번 ${summary.title}`} />}</>}
      tabs={tabs.map(([suffix, label, target]) => ({ to: `${ctfPath(summary)}${suffix}${location.search}`, label, current: target === tab }))} />
      : <div className="pj-head"><Link className="pj-back ctf-back" to={listLink}>← CTF 문제실</Link></div>}
    {summary && <RelatedChapters kind="ctf" id={summary.id} />}
    {state && <div className="ctf-state-wrap">{state}</div>}
    {summary && user && !loading && <MemberChallenge key={`${user.studentId}:${summary.id}`} id={summary.id} studentId={String(user.studentId)} catalog={catalog.data ?? []} search={location.search} view={tab} favorites={favorites} />}
  </main>
}
