import type { CtfCategory, CtfDifficulty } from '../../services/ctfApi'

export const CTF_CATEGORIES: Record<CtfCategory, string> = {
  WEB: '웹', APP: '앱', LOGS: '로그', NETWORK: '네트워크', FORENSICS: '포렌식', CRYPTO: '암호',
}
export const CTF_DIFFICULTIES: Record<CtfDifficulty, string> = {
  BEGINNER: '입문', INTERMEDIATE: '중급', ADVANCED: '심화',
}
