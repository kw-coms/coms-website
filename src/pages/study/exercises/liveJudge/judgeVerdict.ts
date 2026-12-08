// Pure judging rules shared by the page and its tests: output comparison and the verdict shapes.

export const TIME_LIMIT_MS = 1000

export type Verdict =
  | { kind: 'ac'; passed: number; total: number; maxMs: number; sumMs: number }
  | { kind: 'wa'; passed: number; total: number; caseNo: number; expected: string; got: string }
  | { kind: 'tle'; passed: number; total: number; caseNo: number }
  | { kind: 'ole'; passed: number; total: number; caseNo: number }
  /** `infra`: the isolated runner itself failed, which is not the visitor's runtime error. */
  | { kind: 're'; passed: number; total: number; caseNo: number | null; message: string; infra?: true }
  | { kind: 'ce'; message: string }

export const VERDICT_LABEL: Record<Verdict['kind'], string> = {
  ac: '맞았습니다',
  wa: '틀렸습니다',
  tle: '시간 초과',
  ole: '출력 초과',
  re: '런타임 에러',
  ce: '컴파일 에러',
}

/** The word shown for a verdict. */
export const verdictLabel = (verdict: Verdict): string => (verdict.kind === 're' && verdict.infra ? '격리 실행기 오류' : VERDICT_LABEL[verdict.kind])

export const tokens = (text: string): string[] => text.trim().split(/\s+/).filter(Boolean)

/** Whitespace-insensitive token comparison, the way the club judge treats plain-text answers. */
export function sameOutput(expected: string, got: string): boolean {
  const a = tokens(expected)
  const b = tokens(got)
  return a.length === b.length && a.every((token, i) => token === b[i])
}

/** Index of the first token where the two outputs differ (the shorter length when one is a prefix of the other). */
export function firstDifference(expected: string, got: string): number {
  const a = tokens(expected)
  const b = tokens(got)
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  return i
}
