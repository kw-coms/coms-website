import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import MemberLink from '../../../components/MemberLink'
import { requestJudgeClub } from './clubApi'
import './club-social.css'

export type ReviewList = {
  canView: boolean
  canPost: boolean
  total: number
  comments: Array<{ id: string; name: string | null; content: string; at: number; mine: boolean; profileId?: string | null; generation?: string | null }>
}

export type ReviewAdapter = {
  /** Cache key: one entry per member and problem. Add the solved state to refetch right after a solve. */
  key: readonly unknown[]
  list(signal: AbortSignal): Promise<ReviewList>
  post(content: string): Promise<unknown>
  remove(id: string): Promise<unknown>
}

const MAX_LENGTH = 1000
const day = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'short', day: 'numeric' })
const messageOf = (cause: unknown, fallback: string) => cause instanceof Error && cause.message ? cause.message : fallback

/** Solver-only reviews (후기) for one problem; the algorithm judge and the CTF share this view. */
export default function ClubReviews({ adapter }: { adapter: ReviewAdapter }) {
  const queryClient = useQueryClient()
  const query = useQuery({ queryKey: adapter.key, queryFn: ({ signal }) => adapter.list(signal), retry: false })
  const [content, setContent] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const data = query.data

  const refresh = () => queryClient.invalidateQueries({ queryKey: adapter.key })
  const post = async (event: FormEvent) => {
    event.preventDefault()
    const text = content.trim()
    if (!text || busy) return
    setBusy(true)
    setError('')
    try {
      await adapter.post(text)
      setContent('')
      await refresh()
    } catch (cause) {
      setError(messageOf(cause, '후기를 남기지 못했어요.'))
    } finally {
      setBusy(false)
    }
  }
  const remove = async (id: string) => {
    if (busy || !window.confirm('이 후기를 삭제할까요?')) return
    setBusy(true)
    setError('')
    try {
      await adapter.remove(id)
      await refresh()
    } catch (cause) {
      setError(messageOf(cause, '후기를 삭제하지 못했어요.'))
    } finally {
      setBusy(false)
    }
  }

  return <section className="club-reviews" aria-labelledby="club-reviews-title">
    <div className="judge-solvers-head">
      <h2 id="club-reviews-title">후기</h2>
      {data && <p className="judge-solvers-total"><strong>{data.total}</strong>개</p>}
    </div>
    {query.isPending && <p role="status" className="judge-sub-note">후기를 불러오는 중입니다.</p>}
    {query.isError && <p role="alert" className="judge-sub-note">{messageOf(query.error, '후기를 불러오지 못했어요.')} <button type="button" onClick={() => void query.refetch()} disabled={query.isFetching}>다시 시도</button></p>}
    {data && !data.canView && <p className="club-reviews-locked" role="status">
      {data.total > 0 ? `이 문제를 해결하면 후기 ${data.total}개를 볼 수 있어요.` : '이 문제를 해결하면 후기를 읽고 남길 수 있어요.'}
    </p>}
    {data?.canView && <>
      {data.canPost && <form className="club-reviews-form" onSubmit={(event) => void post(event)}>
        <label htmlFor="club-review-text">후기 쓰기</label>
        <textarea id="club-review-text" value={content} maxLength={MAX_LENGTH} rows={4} readOnly={busy} placeholder="풀이 과정이나 막혔던 점, 도움이 된 개념을 남겨 보세요."
          onChange={(event) => setContent(event.target.value)} />
        <div className="club-reviews-foot">
          <span aria-live="off">{content.length}/{MAX_LENGTH}</span>
          <button type="submit" disabled={busy || !content.trim()}>{busy ? '저장 중...' : '후기 남기기'}</button>
        </div>
      </form>}
      {data.comments.length === 0 ? <p role="status" className="judge-sub-note">아직 후기가 없어요. 첫 후기를 남겨 보세요.</p>
        : <ul className="club-review-list">
          {[...data.comments].sort((a, b) => b.at - a.at).map((item) => <li key={item.id} data-mine={item.mine || undefined}>
            <div className="club-review-meta">
              <strong><MemberLink profileId={item.profileId} name={item.name ?? '이름 미확인 회원'} generation={item.name ? item.generation : null} dense /></strong>
              {Number.isFinite(new Date(item.at).getTime()) && <time dateTime={new Date(item.at).toISOString()}>{day.format(item.at)}</time>}
              {item.mine && <button type="button" onClick={() => void remove(item.id)} disabled={busy} aria-label="내 후기 삭제">삭제</button>}
            </div>
            <p>{item.content}</p>
          </li>)}
        </ul>}
    </>}
    {error && <p role="alert" className="club-reviews-error">{error}</p>}
  </section>
}

/** The algorithm judge's reviews: the runner's comment-list / comment-post / comment-delete actions. */
export function JudgeReviews({ number, studentId, solved }: { number: number; studentId: string | number; solved?: boolean }) {
  return <ClubReviews adapter={{
    key: ['judge-reviews', studentId, number, Boolean(solved)],
    list: (signal) => requestJudgeClub<ReviewList>({ action: 'comment-list', problemNumber: number }, signal),
    post: (text) => requestJudgeClub({ action: 'comment-post', problemNumber: number, content: text }),
    remove: (id) => requestJudgeClub({ action: 'comment-delete', problemNumber: number, id }),
  }} />
}
