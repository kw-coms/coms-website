import { useQuery } from '@tanstack/react-query'
import { useAuth } from '../../../contexts/useAuth'
import { renewSessionAfter401, sessionGeneration } from '../../../services/apiClient'
import { LANG_NAMES, type ExLang } from './types'
import type { GradeReport } from './grade'

export const SUBMISSION_VERDICTS = {
  accepted: '맞았습니다!!', wrong: '틀렸습니다', timeout: '시간 초과', memory: '메모리 초과', runtime: '런타임 에러', truncated: '출력 초과', compile: '컴파일 에러',
} as const
/** The local-only state of a submission still being graded; the server never sends it. */
export const PENDING_LABEL = '채점 중'
export type SubmissionVerdict = keyof typeof SUBMISSION_VERDICTS
export const SUBMISSION_CONTEXTS = { practice: '연습', battle: '배틀', tournament: '대회' } as const
export type SubmissionContext = keyof typeof SUBMISSION_CONTEXTS

export interface Submission {
  id: string; number: number; lang: string; verdict: SubmissionVerdict
  passed: number; total: number; timeMs: number | null; context: SubmissionContext; at: number
}

const isVerdict = (value: unknown): value is SubmissionVerdict => typeof value === 'string' && Object.hasOwn(SUBMISSION_VERDICTS, value)
const isContext = (value: unknown): value is SubmissionContext => typeof value === 'string' && Object.hasOwn(SUBMISSION_CONTEXTS, value)

/** Drops malformed rows instead of failing the whole table. */
export function readSubmissions(value: unknown): Submission[] {
  const rows = (value as { submissions?: unknown } | null)?.submissions
  if (!Array.isArray(rows)) return []
  return rows.flatMap((row: Record<string, unknown> | null) => {
    const at = typeof row?.at === 'number' ? row.at : Date.parse(String(row?.at))
    if (!row || !Number.isSafeInteger(row.number) || !isVerdict(row.verdict) || !Number.isFinite(new Date(at).getTime())) return []
    return [{
      id: String(row.id ?? `${row.number}-${at}`), number: row.number as number, lang: typeof row.lang === 'string' ? row.lang : '',
      verdict: row.verdict, passed: Number.isFinite(row.passed) ? Number(row.passed) : 0, total: Number.isFinite(row.total) ? Number(row.total) : 0,
      timeMs: typeof row.timeMs === 'number' && Number.isFinite(row.timeMs) ? row.timeMs : null,
      context: isContext(row.context) ? row.context : 'practice', at,
    }]
  })
}

/** The verdict a graded run gets in the submissions table: the first case that did not pass decides. */
export function verdictOfGrade(grade: GradeReport): SubmissionVerdict {
  if (grade.compileError) return 'compile'
  if (grade.solved) return 'accepted'
  const failed = grade.cases.find((test) => test.verdict !== 'correct')?.verdict
  return failed === 'timeout' || failed === 'memory' || failed === 'runtime' || failed === 'truncated' ? failed : 'wrong'
}

export const SUBMISSIONS_KEY = 'judge-submissions'

/** My submissions, newest first; a missing endpoint (404) reads as "no records yet". */
export async function fetchSubmissions(problem: number | undefined, signal?: AbortSignal): Promise<Submission[]> {
      const query = problem === undefined ? 'view=submissions' : `view=submissions&problem=${problem}`
      const generation = sessionGeneration()
      const attempt = () => fetch(`/study/api/progress?${query}`, { credentials: 'same-origin', cache: 'no-store', signal })
      let response = await attempt()
      // An expired access cookie with a live refresh cookie: renew once, as the run requests do.
      if (response.status === 401 && await renewSessionAfter401(generation) === 'refreshed') response = await attempt()
      if (response.status === 404) return []
      if (!response.ok) throw new Error('제출 기록을 불러오지 못했어요.')
      return readSubmissions(await response.json())
}

export function useSubmissions(problem?: number) {
  const { user } = useAuth()
  return useQuery({
    queryKey: [SUBMISSIONS_KEY, sessionGeneration(), problem ?? 'all'],
    enabled: Boolean(user),
    retry: false,
    staleTime: 0,
    queryFn: ({ signal }) => fetchSubmissions(problem, signal),
  })
}

const KST = { timeZone: 'Asia/Seoul' } as const
const absolute = new Intl.DateTimeFormat('ko-KR', { ...KST, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
export const formatKst = (at: number) => absolute.format(at)

export function formatAgo(at: number, now = Date.now()): string {
  const seconds = Math.round((now - at) / 1000)
  if (seconds < 45) return '방금'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes}분 전`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}시간 전`
  return `${Math.round(hours / 24)}일 전`
}

export const langName = (lang: string) => LANG_NAMES[lang as ExLang] ?? (lang || '-')
