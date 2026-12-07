import { request } from './apiClient'

export type CtfCategory = 'WEB' | 'APP' | 'REVERSING' | 'CRYPTO' | 'FORENSICS' | 'NETWORK' | 'LOGS' | 'STEGO' | 'MISC'
export type CtfDifficulty = 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED'
export type CtfSummary = {
  id: string
  title: string
  category: CtfCategory
  difficulty: CtfDifficulty
  points: number
  summary: string
  solvedCount: number
}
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
export const getCtfProgress = (): Promise<CtfProgress> => request('/api/ctf/progress')
export const submitCtfFlag = (id: string, flag: string): Promise<CtfSubmission> =>
  request(`${base}/${encodeURIComponent(id)}/submissions`, { method: 'POST', body: JSON.stringify({ flag }) })
