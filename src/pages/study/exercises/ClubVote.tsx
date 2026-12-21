import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { requestJudgeClub, type ClubVoteView } from './clubApi'
import { judgeTier } from './judgeTiers'
import './club-social.css'

// Mirrors the runner's VOTED_TIER_MIN.
const VOTED_TIER_MIN = 3

// A vote cast before the range was capped can sit above maxTier: treat it as unset.
const validOwn = (own: number | null, maxTier: number) => own !== null && own >= 1 && own <= maxTier ? String(own) : ''

export type VoteAdapter = {
  /** Changes when the vote must be reloaded: another problem, or the caller just solved it. */
  key: string
  load(signal: AbortSignal): Promise<ClubVoteView>
  save(tier: number): Promise<ClubVoteView>
  /** Runs after a saved vote, to refresh the catalog's voted tier. */
  onSaved?(): void
}

export default function ClubVote({ adapter, maxTier = 31 }: { adapter: VoteAdapter; maxTier?: number }) {
  const [vote, setVote] = useState<ClubVoteView | null>(null)
  const [selected, setSelected] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const latest = useRef(adapter)
  // 고른 값이 있으면 다시 불러와도 지우지 않는다: 풀이 기록이 늦게 와 투표를 한 번 더 읽을 때 방금 고른 등급이 사라졌다.
  const touched = useRef(false)
  useEffect(() => { latest.current = adapter })

  useEffect(() => {
    const controller = new AbortController()
    void latest.current.load(controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return
        setVote(result)
        if (!touched.current) setSelected(validOwn(result.ownVote, maxTier))
      })
      .catch((cause) => {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : '투표를 불러오지 못했어요.')
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [adapter.key, attempt, maxTier])

  const save = async () => {
    const tier = Number(selected)
    if (!vote?.canVote || saving || !Number.isInteger(tier) || tier < 1 || tier > maxTier) return
    setSaving(true)
    setError('')
    try {
      const result = await adapter.save(tier)
      setVote(result)
      touched.current = false
      setSelected(validOwn(result.ownVote, maxTier))
      adapter.onSaved?.()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '투표를 저장하지 못했어요.')
    } finally {
      setSaving(false)
    }
  }

  return <section className="club-vote" aria-labelledby="club-vote-title">
    <div className="club-vote-head">
      <h2 id="club-vote-title">난이도 투표</h2>
      {vote && <p role="status">{vote.count}명 참여{vote.median !== null && ` · 중간값 ${judgeTier({ level: 1, difficultyTier: Math.min(vote.median, maxTier) }).label}`}{vote.count < VOTED_TIER_MIN && ` · ${VOTED_TIER_MIN}명 이상 투표하면 이 값이 문제 난도가 돼요`}</p>}
    </div>
    {loading && <p role="status">투표를 불러오는 중...</p>}
    {error && <p role="alert">{error}</p>}
    {!loading && error && <button type="button" onClick={() => { setVote(null); setLoading(true); setError(''); setAttempt((value) => value + 1) }}>다시 시도</button>}
    {vote && <>
      {vote.canVote ? <div className="club-vote-form">
        <label>체감 난이도
          <select value={selected} onChange={(event) => { touched.current = true; setSelected(event.target.value) }}>
            <option value="">등급 선택</option>
            {Array.from({ length: maxTier }, (_, index) => index + 1).map((value) => <option key={value} value={value}>{judgeTier({ level: 1, difficultyTier: value }).label}</option>)}
          </select>
        </label>
        <button type="button" onClick={() => void save()} disabled={saving || !selected}>{saving ? '저장 중...' : vote.ownVote === null || !validOwn(vote.ownVote, maxTier) ? '투표하기' : '투표 변경'}</button>
      </div> : <p>이 문제를 해결하면 난이도에 투표할 수 있어요.</p>}
      {validOwn(vote.ownVote, maxTier) !== '' && vote.ownVote !== null && <p>내 투표 {judgeTier({ level: 1, difficultyTier: vote.ownVote }).label}</p>}
    </>}
  </section>
}

/** The algorithm judge's vote: the runner's vote-get / vote-put actions. */
export function JudgeVote({ number, solved }: { number: number; solved?: boolean }) {
  const queryClient = useQueryClient()
  return <ClubVote key={number} adapter={{
    key: `${number}:${solved}`,
    load: (signal) => requestJudgeClub<ClubVoteView>({ action: 'vote-get', problemNumber: number }, signal),
    save: (tier) => requestJudgeClub<ClubVoteView>({ action: 'vote-put', problemNumber: number, tier }),
    // The catalog and header use the median once enough members voted.
    // A stats request still in flight may have read the votes before this one.
    onSaved: () => void queryClient.cancelQueries({ queryKey: ['judge-catalog-stats'] }).then(() => queryClient.invalidateQueries({ queryKey: ['judge-catalog-stats'] })),
  }} />
}
