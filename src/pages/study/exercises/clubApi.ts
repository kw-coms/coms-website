import { request, type ApiError } from '../../../services/apiClient'

export interface BattleView {
  code: string
  problemNumber: number
  durationMinutes: number
  status: 'waiting' | 'active' | 'settling' | 'finished' | 'expired' | 'cancelled'
  createdAt: number
  startedAt: number | null
  endsAt: number | null
  yourAcceptedAt: number | null
  opponentAcceptedAt: number | null
  isHost: boolean
  opponentJoined: boolean
  result: 'win' | 'loss' | 'draw' | 'unsolved' | null
}

export interface ClubSetView {
  id: string
  title: string
  problemNumbers: number[]
  shared: boolean
  updatedAt: number
  owned: boolean
}

export interface ClubVoteView {
  count: number
  median: number | null
  ownVote: number | null
  canVote: boolean
}

export interface CatalogProblemStats {
  solved: number
  accepted: number
  wrong: number
  likes?: number
  liked?: boolean
}

export type CatalogStatsResponse = { stats: Record<number, CatalogProblemStats> }

export async function requestJudgeClub<T>(body: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  try {
    return await request('/study/api/club', { method: 'POST', body: JSON.stringify(body), signal }) as T
  } catch (error) {
    if (error instanceof Error && 'responseData' in error) {
      const { status, responseData } = error as ApiError
      if (status >= 400 && status < 500 && responseData && typeof responseData === 'object' &&
          'messageKo' in responseData && typeof responseData.messageKo === 'string') {
        error.message = responseData.messageKo
      }
    }
    throw error
  }
}

export async function requestCatalogStats(signal?: AbortSignal): Promise<CatalogStatsResponse> {
  const response = await requestJudgeClub<unknown>({ action: 'vote-stats' }, signal)
  if (!response || typeof response !== 'object' || !('stats' in response) ||
      !response.stats || typeof response.stats !== 'object' || Array.isArray(response.stats) ||
      Object.values(response.stats).some((value) => {
        if (!value || typeof value !== 'object') return true
        const stats = value as CatalogProblemStats
        return ![stats.solved, stats.accepted, stats.wrong].every((count) => Number.isSafeInteger(count) && count >= 0) ||
          (stats.likes !== undefined && (!Number.isSafeInteger(stats.likes) || stats.likes < 0)) ||
          (stats.liked !== undefined && typeof stats.liked !== 'boolean')
      })) throw new Error('문제 통계 응답을 확인하지 못했습니다.')
  return response as CatalogStatsResponse
}

/** Which reference answers members may open; admins may open and publish every one. */
export interface AnswerAccess { published: string[]; canManage: boolean }
export interface ProblemAnswerView { problem: string; solution: Record<string, string>; explain: string; published: boolean }

export const requestAnswerAccess = (signal?: AbortSignal) => requestJudgeClub<AnswerAccess>({ action: 'answer-list' }, signal)
export const requestProblemAnswer = (problem: string, signal?: AbortSignal) =>
  requestJudgeClub<ProblemAnswerView>({ action: 'answer-get', problem }, signal)
export const publishProblemAnswer = (problem: string, published: boolean) =>
  requestJudgeClub<{ problem: string; published: boolean }>({ action: 'answer-publish', problem, published })
