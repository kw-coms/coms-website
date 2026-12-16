import { request, requestBlob, requestNoContent } from './apiClient'

export type CtfCategory = 'WEB' | 'APP' | 'REVERSING' | 'CRYPTO' | 'FORENSICS' | 'NETWORK' | 'LOGS' | 'STEGO' | 'MISC'
export type CtfDifficulty = 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED'
export type CtfSummary = {
  id: string
  /** Stable 1..N number shown as "문제 N번". Missing while the backend predates numbering: links fall back to the id. */
  number?: number
  title: string
  category: CtfCategory
  difficulty: CtfDifficulty
  points: number
  summary: string
  solvedCount: number
  /** The algorithm judge's scale: 1 = Bronze V … 30 = Ruby I. */
  tier: number
  /** Present once enough members voted: the vote count and the median tier that replaces `tier`. */
  votes?: number
  votedTier?: number
}
/** `solvedAt` is the server's local time (KST) without a zone, as the other club APIs send it. */
/** `profileId` and `generation` turn the name into "60기 홍길동" linking to the profile; either may be missing. */
export type CtfSolver = { name: string; solvedAt: string; profileId?: string | null; generation?: string | null }
export type CtfDetail = {
  challenge: CtfSummary
  briefing: string
  hint: string
  flagFormat: string
  artifacts: Array<{ name: string; content: string }>
  /** Absent on a backend that predates attachments. */
  attachments?: Array<{ name: string; size: number; sha256: string }>
  /** Credits and the member-only rail; all absent on a backend that predates the rail. `explanation` only reaches a member who solved it. */
  author?: string
  source?: string
  sourceUrl?: string
  /** yyyy-MM-dd */
  publishedAt?: string
  explanation?: string
  firstBlood?: CtfSolver
  /** Newest first, at most 5. */
  recentSolvers?: CtfSolver[]
  /** The live lab of this challenge. Absent unless the server has labs on and a lab for it. */
  labId?: string | null
}
export type CtfProgress = { solvedIds: string[] }
export type CtfSubmission = { correct: boolean; firstSolve: boolean }

const base = '/api/ctf/challenges'

/** Fetched with the session (and its 401 refresh) rather than a bare link, then saved by the caller. */
export const downloadCtfFile = (id: string, name: string): Promise<Blob> => requestBlob(`${base}/${encodeURIComponent(id)}/files/${encodeURIComponent(name)}`)
export const listCtfChallenges = (): Promise<CtfSummary[]> => request(base)
export const getCtfChallenge = (id: string): Promise<CtfDetail> => request(`${base}/${encodeURIComponent(id)}`)
export const listCtfSolvers = (id: string): Promise<CtfSolver[]> => request(`${base}/${encodeURIComponent(id)}/solvers`)
export const getCtfProgress = (): Promise<CtfProgress> => request('/api/ctf/progress')
export const submitCtfFlag = (id: string, flag: string): Promise<CtfSubmission> =>
  request(`${base}/${encodeURIComponent(id)}/submissions`, { method: 'POST', body: JSON.stringify({ flag }) })

export type CtfVote = { count: number; median: number | null; ownVote: number | null; canVote: boolean }
export const getCtfVote = (id: string, signal?: AbortSignal): Promise<CtfVote> => request(`${base}/${encodeURIComponent(id)}/vote`, { signal })
export const putCtfVote = (id: string, tier: number): Promise<CtfVote> =>
  request(`${base}/${encodeURIComponent(id)}/vote`, { method: 'PUT', body: JSON.stringify({ tier }) })

export type CtfReviewList = { canView: boolean; canPost: boolean; total: number; comments: Array<{ id: string; name: string | null; content: string; at: number; mine: boolean; profileId?: string | null; generation?: string | null }> }
export const listCtfReviews = (id: string, signal?: AbortSignal): Promise<CtfReviewList> => request(`${base}/${encodeURIComponent(id)}/comments`, { signal })
export const postCtfReview = (id: string, content: string): Promise<unknown> =>
  request(`${base}/${encodeURIComponent(id)}/comments`, { method: 'POST', body: JSON.stringify({ content }) })
export const deleteCtfReview = (id: string, commentId: string): Promise<void> =>
  requestNoContent(`${base}/${encodeURIComponent(id)}/comments/${encodeURIComponent(commentId)}`, { method: 'DELETE' })
