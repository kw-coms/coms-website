import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { deleteRating, putRating, ratingKey, ratingsKey, type RatingKind, type RatingSummary } from '../../../services/ratingApi'

/**
 * 1~10 picker as a radio group. Arrow keys only move the choice here; "평점 남기기" saves it.
 * `eligible` mirrors the server rule (half of the lectures) so the control can say why it is closed; `null` while progress loads. The server decides.
 */
export default function RatingControl({ kind, id, memberId, eligible, lectures, summary }: { kind: RatingKind; id: string; memberId: string; eligible: boolean | null; lectures: { done: number; total: number }; summary: RatingSummary | undefined }) {
  const client = useQueryClient()
  const location = useLocation()
  const mine = summary?.mine ?? null
  const [picked, setPicked] = useState<number | null>(null)
  const [message, setMessage] = useState('')
  const key = ratingKey(kind, id, memberId)
  const done = (next: RatingSummary) => { client.setQueryData(key, next); void client.invalidateQueries({ queryKey: ratingsKey(kind) }) }
  const save = useMutation({
    mutationFn: (score: number) => putRating(kind, id, score),
    onSuccess: (next, score) => { setPicked(null); setMessage(`${score}점으로 평점을 남겼어요.`); done(next) },
    onError: (error) => setMessage(error instanceof Error && error.message ? error.message : '평점을 남기지 못했어요.'),
  })
  const clear = useMutation({
    mutationFn: () => deleteRating(kind, id),
    onSuccess: (next) => { setPicked(null); setMessage('내 평점을 지웠어요.'); done(next) },
    onError: () => setMessage('평점을 지우지 못했어요. 다시 시도해 주세요.'),
  })
  const busy = save.isPending || clear.isPending
  const open = eligible === true
  const current = picked ?? mine
  if (!memberId) return <div className="unit-rate"><h3>이 Unit 평가하기</h3><p className="unit-rate-note"><Link to="/login" state={{ from: location }}>로그인</Link>하고 강의를 절반 이상 들으면 평점을 남길 수 있어요.</p></div>
  return <div className="unit-rate">
    <h3 id={`rate-${id}`}>이 Unit 평가하기</h3>
    {eligible === null && <p className="unit-rate-note">불러오는 중…</p>}
    {eligible === false && <p className="unit-rate-note">강의를 절반 이상 들으면 평점을 남길 수 있어요. 지금 강의 {lectures.done}/{lectures.total}</p>}
    <div role="radiogroup" aria-labelledby={`rate-${id}`} className="unit-rate-scale" aria-busy={busy}>
      {Array.from({ length: 10 }, (_, i) => i + 1).map((score) => <label key={score} className={current === score ? 'is-on' : undefined}>
        <input type="radio" name={`rate-${id}`} aria-label={`${score}점`} value={score} checked={current === score} disabled={!open} onChange={() => { if (!busy) setPicked(score) }} />
        <span aria-hidden="true">{score}</span>
      </label>)}
    </div>
    <div className="unit-rate-foot">
      <span>{mine ? `내 평점 ${mine}점` : open ? '1점부터 10점까지 고를 수 있어요' : ''}</span>
      {mine !== null && <button type="button" className="unit-link-button" disabled={busy} onClick={() => clear.mutate()}>내 평점 지우기</button>}
    </div>
    {open && <button type="button" className="ui-btn ui-btn--primary ui-btn--block" disabled={busy || picked === null || picked === mine} onClick={() => picked !== null && save.mutate(picked)}>평점 남기기</button>}
    <p className="unit-rate-msg" role="status" aria-live="polite">{message}</p>
  </div>
}
