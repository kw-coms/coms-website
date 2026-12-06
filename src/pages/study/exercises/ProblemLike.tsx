import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Heart } from 'lucide-react'
import { sessionGeneration } from '../../../services/apiClient'
import { requestJudgeClub, type CatalogStatsResponse } from './clubApi'

export default function ProblemLike({ number }: { number: number }) {
  const queryClient = useQueryClient()
  const queryKey = ['judge-catalog-stats', sessionGeneration()]
  const { data, isError, refetch } = useQuery({
    queryKey,
    queryFn: ({ signal }) => requestJudgeClub<CatalogStatsResponse>({ action: 'vote-stats' }, signal),
    staleTime: 30_000,
    retry: false,
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const stats = data?.stats[number]

  const toggle = async () => {
    if (!data || busy) return
    setBusy(true)
    setError('')
    try {
      const result = await requestJudgeClub<{ likes: number; liked: boolean }>({ action: 'vote-like', problemNumber: number, liked: !stats?.liked })
      queryClient.setQueryData<CatalogStatsResponse>(queryKey, (current) => current && ({
        stats: { ...current.stats, [number]: { solved: 0, accepted: 0, wrong: 0, ...current.stats[number], ...result } },
      }))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '좋아요를 저장하지 못했어요.')
    } finally {
      setBusy(false)
    }
  }

  return <div>
    {data ? <button type="button" className="judge-tools-link" aria-pressed={Boolean(stats?.liked)} disabled={busy} onClick={() => void toggle()}>
      <Heart size={15} fill={stats?.liked ? 'currentColor' : 'none'} aria-hidden="true" /> 좋아요 {stats?.likes ?? 0}
    </button> : isError ? <p role="alert">좋아요를 불러오지 못했습니다. <button type="button" onClick={() => void refetch()}>다시 시도</button></p> : <p role="status">좋아요를 불러오는 중...</p>}
    {error && <p role="alert">{error}</p>}
  </div>
}
