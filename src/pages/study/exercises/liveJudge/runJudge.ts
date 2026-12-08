import { CASE_COUNT, caseExpected, caseInput } from './judgeCases'
import { SandboxError, type CompileResult, type JudgeSandbox } from './judgeSandbox'
import { sameOutput, TIME_LIMIT_MS, type Verdict } from './judgeVerdict'

/** What the page paints, in the order it really happens. */
export type JudgeEvent =
  | { stage: 'compile'; state: 'run' | 'ok' | 'bad'; ms?: number }
  | { stage: 'sandbox'; state: 'run' | 'ok' | 'bad' | 'skip'; ms?: number }
  | { stage: 'case'; index: number; state: 'run' | 'ok' | 'bad' | 'tle' | 'ole' | 're' | 'skip'; ms?: number }
  | { stage: 'verdict'; verdict: Verdict }

export type JudgeOptions = {
  sandbox: JudgeSandbox
  code: string
  onEvent: (event: JudgeEvent) => void
  /** Optional pacing: resolves once `minMs` have passed since `startedAt`. Never delays a result that is not ready yet. */
  hold?: (startedAt: number, minMs: number) => Promise<void>
  now?: () => number
  limitMs?: number
  /** Called once when the sandbox itself failed, so the page can drop the frame and start a fresh one next time. */
  onSandboxError?: () => void
}

/** The most of a wrong answer the verdict keeps; the page only shows the first tokens. */
const GOT_LIMIT = 20_000

/** Compile, sandbox, then the cases in order, stopping at the first failing one. Always ends with one verdict event. */
export async function runJudge({ sandbox, code, onEvent, hold, now = () => performance.now(), limitMs = TIME_LIMIT_MS, onSandboxError }: JudgeOptions): Promise<Verdict> {
  const pace = hold ?? (() => Promise.resolve())
  const finish = (verdict: Verdict) => { onEvent({ stage: 'verdict', verdict }); return verdict }
  const skipFrom = (from: number) => { for (let j = from; j < CASE_COUNT; j++) onEvent({ stage: 'case', index: j, state: 'skip' }) }

  onEvent({ stage: 'compile', state: 'run' })
  const c0 = now()
  /** A sandbox failure is not the visitor's mistake: say so, and let the page replace the frame. */
  const infra = (error: Error, passed: number, stage: 'compile' | 'sandbox' | 'case', from: number) => {
    onSandboxError?.()
    if (stage === 'compile') onEvent({ stage: 'compile', state: 'bad' })
    onEvent({ stage: 'sandbox', state: 'bad' })
    skipFrom(from)
    return finish({ kind: 're', passed, total: CASE_COUNT, caseNo: null, message: `격리 실행기 오류: ${error.message}` })
  }

  let compiled: CompileResult
  try { compiled = await sandbox.compile(code) } catch (error) {
    if (error instanceof SandboxError) return infra(error, 0, 'compile', 0)
    throw error
  }
  await pace(c0, 170)
  if (compiled.ok === false) {
    onEvent({ stage: 'compile', state: 'bad' })
    onEvent({ stage: 'sandbox', state: 'skip' })
    skipFrom(0)
    return finish({ kind: 'ce', message: compiled.message })
  }
  onEvent({ stage: 'compile', state: 'ok', ms: compiled.ms })

  onEvent({ stage: 'sandbox', state: 'run' })
  const s0 = now()
  let workerMs: number
  try { workerMs = await sandbox.prepare() } catch (error) {
    return infra(error as Error, 0, 'sandbox', 0)
  }
  await pace(s0, 190)
  onEvent({ stage: 'sandbox', state: 'ok', ms: workerMs })

  let passed = 0
  let maxMs = 0
  let sumMs = 0
  for (let i = 0; i < CASE_COUNT; i++) {
    const t0 = now()
    onEvent({ stage: 'case', index: i, state: 'run' })
    if (i > 0) {
      try { await sandbox.prepare() } catch (error) {
        if (error instanceof SandboxError) { onEvent({ stage: 'case', index: i, state: 're' }); return infra(error, passed, 'case', i + 1) }
      }
    }
    let result
    try { result = await sandbox.run(code, caseInput(i), limitMs) } catch (error) {
      if (error instanceof SandboxError) { onEvent({ stage: 'case', index: i, state: 're' }); return infra(error, passed, 'case', i + 1) }
      result = { k: 're' as const, err: (error as Error).message }
    }
    await pace(t0, 80)
    if (result.k === 'ok') {
      if (sameOutput(caseExpected(i), result.out)) {
        passed++
        maxMs = Math.max(maxMs, result.ms)
        sumMs += result.ms
        onEvent({ stage: 'case', index: i, state: 'ok', ms: result.ms })
        continue
      }
      onEvent({ stage: 'case', index: i, state: 'bad' })
      skipFrom(i + 1)
      return finish({ kind: 'wa', passed, total: CASE_COUNT, caseNo: i + 1, expected: caseExpected(i), got: result.out.slice(0, GOT_LIMIT) })
    }
    skipFrom(i + 1)
    if (result.k === 'tle') {
      onEvent({ stage: 'case', index: i, state: 'tle' })
      return finish({ kind: 'tle', passed, total: CASE_COUNT, caseNo: i + 1 })
    }
    if (result.k === 'ole') {
      onEvent({ stage: 'case', index: i, state: 'ole' })
      return finish({ kind: 'ole', passed, total: CASE_COUNT, caseNo: i + 1 })
    }
    if (result.k === 'ce') {
      onEvent({ stage: 'case', index: i, state: 're' })
      return finish({ kind: 'ce', message: result.err })
    }
    onEvent({ stage: 'case', index: i, state: 're' })
    return finish({ kind: 're', passed, total: CASE_COUNT, caseNo: i + 1, message: result.err })
  }
  return finish({ kind: 'ac', passed, total: CASE_COUNT, maxMs, sumMs })
}
