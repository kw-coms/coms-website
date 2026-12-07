import { request } from './apiClient'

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
}
/** `solvedAt` is the server's local time (KST) without a zone, as the other club APIs send it. */
export type CtfSolver = { name: string; solvedAt: string }
export type CtfDetail = {
  challenge: CtfSummary
  briefing: string
  hint: string
  flagFormat: string
  artifacts: Array<{ name: string; content: string }>
}
export type CtfProgress = { solvedIds: string[] }
export type CtfSubmission = { correct: boolean; firstSolve: boolean }

const base = '/api/ctf/challenges'

export const listCtfChallenges = (): Promise<CtfSummary[]> => request(base)
export const getCtfChallenge = (id: string): Promise<CtfDetail> => request(`${base}/${encodeURIComponent(id)}`)
export const listCtfSolvers = (id: string): Promise<CtfSolver[]> => request(`${base}/${encodeURIComponent(id)}/solvers`)
export const getCtfProgress = (): Promise<CtfProgress> => request('/api/ctf/progress')
export const submitCtfFlag = (id: string, flag: string): Promise<CtfSubmission> =>
  request(`${base}/${encodeURIComponent(id)}/submissions`, { method: 'POST', body: JSON.stringify({ flag }) })
