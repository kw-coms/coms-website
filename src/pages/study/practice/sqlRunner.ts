import { runTests } from '../exercises/api'
import { SQL_INTERMEDIATE_RUNNER_CODE, SQL_RUNNER_CODE } from './sqlRunnerCode'
import type { SqlCourseId, SqlExercise } from './sqlBank'

export type SqlGrade =
  | { kind: 'graded'; passed: boolean; actual: unknown[][]; expected: unknown[][]; dataSet: number; error?: string }
  | { kind: 'unavailable'; message: string }
  | { kind: 'login' }

export async function gradeSql(exercise: SqlExercise, query: string, signal?: AbortSignal, courseId: SqlCourseId = 'sql'): Promise<SqlGrade> {
  if (!query.trim()) return { kind: 'unavailable', message: 'SQL 쿼리를 입력해 주세요.' }
  if (new TextEncoder().encode(query).length > 2048) return { kind: 'unavailable', message: '쿼리는 2KB 이하로 작성해 주세요.' }
  const tests = [0, 1].map((variant) => JSON.stringify({ query, reference: exercise.solution, variant }))
  const code = courseId === 'sql-intermediate' ? SQL_INTERMEDIATE_RUNNER_CODE : SQL_RUNNER_CODE
  const result = await runTests('python', code, tests, signal)
  if (result.kind === 'login') return { kind: 'login' }
  if (result.kind !== 'output') return { kind: 'unavailable', message: result.messageKo }
  const runs = result.output.results
  if (runs.length !== tests.length || runs.some((run) => run.skipped || run.exitCode !== 0 || run.timedOut || run.truncated)) {
    return { kind: 'unavailable', message: '실습 실행을 마치지 못했어요. 잠시 뒤 다시 시도해 주세요.' }
  }
  try {
    const grades = runs.map((run) => JSON.parse(run.stdout) as { passed: boolean; actual?: unknown[][]; expected?: unknown[][]; error?: string })
    if (grades.some((grade) => typeof grade.passed !== 'boolean')) throw new Error('Invalid grade')
    const firstFailure = grades.findIndex((grade) => !grade.passed)
    const displayed = grades[firstFailure >= 0 ? firstFailure : 0]
    return {
      kind: 'graded',
      passed: grades.every((grade) => grade.passed),
      actual: displayed.actual ?? [],
      expected: displayed.expected ?? [],
      dataSet: firstFailure >= 0 ? firstFailure + 1 : 1,
      ...(displayed.error ? { error: displayed.error } : {}),
    }
  } catch {
    return { kind: 'unavailable', message: '실습 결과를 읽지 못했어요. 다시 시도해 주세요.' }
  }
}
