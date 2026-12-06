import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useLocation, useParams } from 'react-router-dom'
import PageHeading from '../../components/PageHeading'
import MembersGate, { AuthCheckFailed } from '../../components/MembersGate'
import { useAuth } from '../../contexts/useAuth'
import { getCtfChallenge, getCtfProgress, listCtfChallenges, submitCtfFlag } from '../../services/ctfApi'
import { CTF_CATEGORIES, CTF_DIFFICULTIES } from './ctfLabels'
import './ctf.css'

function MemberChallenge({ id, studentId }: { id: string; studentId: string }) {
  const client = useQueryClient()
  const detail = useQuery({ queryKey: ['ctf', 'challenge', studentId, id], queryFn: () => getCtfChallenge(id), retry: false })
  const progressKey = ['ctf', 'progress', studentId]
  const progress = useQuery({ queryKey: progressKey, queryFn: getCtfProgress })
  const [flag, setFlag] = useState('')
  const [pending, setPending] = useState(false)
  const [feedback, setFeedback] = useState('')
  const solved = progress.data?.solvedIds.includes(id) ?? false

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
        <h3>{artifact.name}</h3>
        <pre tabIndex={0}>{artifact.content}</pre>
      </section>)}</div>
      <details className="ctf-hint"><summary>힌트 보기</summary><p>{detail.data.hint}</p></details>
    </article>
    <aside className="ctf-answer">
      <h2>플래그 제출</h2>
      <p>{detail.data.flagFormat}</p>
      {progress.isError && <p role="alert">해결 기록을 불러오지 못했습니다. <button type="button" onClick={() => void progress.refetch()}>다시 시도</button></p>}
      {solved && <p className="ctf-solved" role="status">✓ 해결한 문제</p>}
      <form onSubmit={(event) => void submit(event)}>
        <label htmlFor="ctf-flag">찾은 플래그</label>
        <input id="ctf-flag" name="flag" type="text" autoComplete="off" autoCapitalize="off" spellCheck={false}
          maxLength={90} value={flag} onChange={(event) => setFlag(event.target.value)} placeholder="COMS{...}" />
        <button type="submit" disabled={pending || !flag.trim()}>{pending ? '확인 중…' : '제출하고 확인'}</button>
      </form>
      {feedback && <p role="status" className="ctf-feedback">{feedback}</p>}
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
      <header className="ctf-detail-head"><div className="ctf-card-meta"><span>{CTF_CATEGORIES[summary.category]}</span><span>{CTF_DIFFICULTIES[summary.difficulty]}</span><span>{summary.points}점</span><span>{summary.solvedCount}명 해결</span></div>
        <PageHeading>{summary.title}</PageHeading><p>{summary.summary}</p></header>
      {loading ? <p role="status" className="ctf-state">회원 상태를 확인하는 중…</p>
        : user ? <MemberChallenge key={`${user.studentId}:${id}`} id={id} studentId={String(user.studentId)} />
          : authError ? <AuthCheckFailed /> : <MembersGate heading="h2" title="문제 자료는 동아리원만 볼 수 있어요">로그인하면 자료를 분석하고 플래그를 제출할 수 있어요.</MembersGate>}
    </>}
  </div></main>
}
