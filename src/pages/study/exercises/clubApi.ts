import { request, sessionGeneration, type ApiError } from '../../../services/apiClient'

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

/** What someone who has not joined yet may see of a waiting room: no problem, no members. */
export interface BattleInvite {
  code: string
  status: BattleView['status']
  durationMinutes: number
  problemCount: number
  createdAt: number
  expiresAt: number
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
  /** Present once enough verified solvers voted: their median replaces the problem's own tier. */
  votes?: number
  votedTier?: number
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
          (stats.liked !== undefined && typeof stats.liked !== 'boolean') ||
          (stats.votedTier !== undefined && (!Number.isInteger(stats.votedTier) || stats.votedTier < 1 || stats.votedTier > 31 ||
            !Number.isSafeInteger(stats.votes) || (stats.votes ?? 0) < 1))
      })) throw new Error('문제 통계 응답을 확인하지 못했습니다.')
  return response as CatalogStatsResponse
}

/** One cache entry for the catalog, the problem header and the like button. */
export const catalogStatsQuery = () => ({
  queryKey: ['judge-catalog-stats', sessionGeneration()],
  queryFn: ({ signal }: { signal?: AbortSignal }) => requestCatalogStats(signal),
  staleTime: 30_000,
  retry: false,
})

/** Which reference answers members may open; admins may open and publish every one. */
export interface AnswerAccess { published: string[]; canManage: boolean }
export interface ProblemAnswerView { problem: string; solution: Record<string, string>; explain: string; published: boolean }

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

export async function requestAnswerAccess(signal?: AbortSignal): Promise<AnswerAccess> {
  const response = await requestJudgeClub<unknown>({ action: 'answer-list' }, signal)
  if (!isRecord(response) || typeof response.canManage !== 'boolean' || !Array.isArray(response.published) ||
      response.published.some((id) => typeof id !== 'string')) throw new Error('답 공개 정보를 확인하지 못했어요.')
  return response as unknown as AnswerAccess
}

export async function requestProblemAnswer(problem: string, signal?: AbortSignal): Promise<ProblemAnswerView> {
  const response = await requestJudgeClub<unknown>({ action: 'answer-get', problem }, signal)
  if (!isRecord(response) || response.problem !== problem || typeof response.explain !== 'string' || typeof response.published !== 'boolean' ||
      !isRecord(response.solution) || Object.values(response.solution).some((code) => typeof code !== 'string')) {
    throw new Error('참고 답안을 확인하지 못했어요.')
  }
  return response as unknown as ProblemAnswerView
}
export const publishProblemAnswer = (problem: string, published: boolean) =>
  requestJudgeClub<{ problem: string; published: boolean }>({ action: 'answer-publish', problem, published })

/** Members who solved a numbered problem, first solver first (at most 100). `solvedAt` is epoch ms; older solves only know the day. */
export interface ProblemSolver { name: string | null; solvedAt: number; profileId?: string | null; generation?: string | null }
export interface ProblemSolvers { total: number; solvers: ProblemSolver[] }

export const requestProblemSolvers = (problem: number, signal?: AbortSignal) =>
  requestJudgeClub<ProblemSolvers>({ action: 'progress-solvers', problem }, signal)
