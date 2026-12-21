import { useCallback, useEffect, useReducer, useRef, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { useCalm } from '../../../hooks/useCalm'
import CodeEditor from '../../study/exercises/liveJudge/CodeEditor'
import { CASE_COUNT, CASE_SIZES, LIVE_PROBLEM_NUMBER, STARTER, MUTATIONS, mutate } from '../../study/exercises/liveJudge/judgeCases'
import { connectSandbox, SANDBOX_ATTRIBUTE, SANDBOX_URL, type JudgeSandbox } from '../../study/exercises/liveJudge/judgeSandbox'
import { runJudge, type JudgeEvent } from '../../study/exercises/liveJudge/runJudge'
import { firstDifference, tokens, TIME_LIMIT_MS, verdictLabel, type Verdict } from '../../study/exercises/liveJudge/judgeVerdict'
import { numberedProblemPath } from '../../study/exercises/problemNumbers'

// The working piece of a themed scroll home: the algorithm hub's judge (the same sandbox, runner and verdict rules), trimmed to
// a panel that sits in the page grid. The engine, the auto-run-once rule and the `fs:judge` events are shared; the look is the theme's:
// every class is `<prefix>-judge...`, `<prefix>-btn`, `<prefix>-cases`, `<prefix>-case`, `<prefix>-bar`, `<prefix>-sr` (prefix defaults to "fs"),
// and the colours should come from CSS variables. A theme may wrap this component, but should not fork it. It is loaded when its section nears the viewport and, when motion is allowed, runs itself once per visit; otherwise it waits for the visitor;
// the frame itself is only created on the first submission or the first touch of the editor. No typing show, no pacing.

/** Window event the judge emits while it runs: detail is {stage:'start'} | {stage:'case', index, state, ms} | {stage:'verdict', verdict}. Canvases listen to it. */
export const JUDGE_EVENT = 'fs:judge'

/** A step is shown for at least this long (the runner asks for 170/190/80 ms; the home stretches it so the cases read one by one). Never delays a result that is not ready. */
const PACE = 1.75
const hold = (startedAt: number, minMs: number) => new Promise<void>((resolve) => setTimeout(resolve, Math.max(0, minMs * PACE - (performance.now() - startedAt))))
const AUTO_KEY = 'coms.folio.autorun:v1'

type CaseState = 'idle' | 'run' | 'ok' | 'bad' | 'tle' | 'ole' | 're' | 'skip'
type Panel = { cases: { state: CaseState; ms?: number }[]; verdict: Verdict | null; running: boolean; submissions: number }
type Action = JudgeEvent | { stage: 'start' }

const idle = (submissions = 0): Panel => ({ cases: Array.from({ length: CASE_COUNT }, () => ({ state: 'idle' as CaseState })), verdict: null, running: false, submissions })

function reduce(panel: Panel, action: Action): Panel {
  switch (action.stage) {
    case 'start': return { ...idle(panel.submissions + 1), running: true }
    case 'case': return { ...panel, cases: panel.cases.map((c, i) => (i === action.index ? { state: action.state, ms: action.ms } : c)) }
    case 'verdict': return { ...panel, verdict: action.verdict, running: false }
    default: return panel
  }
}

const fmtMs = (v: number) => (v < 0.05 ? '<0.1' : v < 10 ? v.toFixed(1) : String(Math.round(v)))
const caseText = (c: { state: CaseState; ms?: number }) => {
  switch (c.state) {
    case 'run': return '…'
    case 'ok': return `${fmtMs(c.ms ?? 0)} ms`
    case 'bad': return 'WA'
    case 'tle': return '시간 초과'
    case 'ole': return 'OLE'
    case 're': return 'RE'
    case 'skip': return '건너뜀'
    default: return '대기'
  }
}

function verdictLine(v: Verdict | null, idleText: string) {
  if (!v) return idleText
  switch (v.kind) {
    case 'ac': return `${verdictLabel(v)} · ${v.passed}/${v.total} 케이스`
    case 'wa': {
      const at = firstDifference(v.expected, v.got)
      const exp = tokens(v.expected).slice(0, 6).join(' ')
      const got = tokens(v.got).slice(0, 6).join(' ')
      return `${verdictLabel(v)} · 케이스 ${v.caseNo} · 기대 ${exp} / 출력 ${got || '(없음)'} (${at + 1}번째 값부터 다름)`
    }
    case 'tle': case 'ole': return `${verdictLabel(v)} · 케이스 ${v.caseNo} · ${v.passed}/${v.total} 통과`
    case 're': return `${verdictLabel(v)} · ${v.message}`
    case 'ce': return `${verdictLabel(v)} · ${v.message}`
  }
}

function deferred() {
  let resolve = () => {}
  const promise = new Promise<void>((r) => { resolve = r })
  return { promise, resolve }
}

export default function JudgePanel({ auto = false, prefix: p = 'fs' }: { auto?: boolean; prefix?: string }) {
  const [code, setCode] = useState(STARTER)
  const [panel, dispatch] = useReducer(reduce, undefined, () => idle())
  const [armed, setArmed] = useState(false)
  const [frameKey, setFrameKey] = useState(0)
  const [announce, setAnnounce] = useState('')
  const [change, setChange] = useState('')
  const root = useRef<HTMLDivElement | null>(null)
  const [reveal, setReveal] = useState(false)
  const editorBox = useRef<HTMLDivElement | null>(null)
  const frame = useRef<HTMLIFrameElement | null>(null)
  const loaded = useRef(deferred())
  const sandbox = useRef<Promise<JudgeSandbox> | null>(null)
  const busy = useRef(false)
  const codeRef = useRef(code)
  const alive = useRef(true)
  const modifier = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'

  useEffect(() => { codeRef.current = code })
  useEffect(() => {
    alive.current = true
    return () => { alive.current = false; void sandbox.current?.then((box) => box.dispose(), () => undefined) }
  }, [])

  const getSandbox = useCallback(() => {
    if (!sandbox.current) {
      let timer = 0
      const attempt = Promise.race([
        loaded.current.promise,
        new Promise<never>((_, reject) => { timer = window.setTimeout(() => reject(new Error('격리 실행기 화면을 불러오지 못했습니다')), 6000) }),
      ]).finally(() => window.clearTimeout(timer)).then(() => {
        if (!frame.current) throw new Error('격리 실행기 화면이 없습니다')
        return connectSandbox(frame.current)
      })
      sandbox.current = attempt
      attempt.catch(() => {
        if (sandbox.current === attempt) {
          sandbox.current = null
          loaded.current = deferred()
          if (alive.current) setFrameKey((k) => k + 1)
        }
      })
    }
    return sandbox.current
  }, [])

  const resetSandbox = useCallback(() => {
    const dead = sandbox.current
    sandbox.current = null
    loaded.current = deferred()
    void dead?.then((box) => box.dispose(), () => undefined)
    if (alive.current) setFrameKey((k) => k + 1)
  }, [])

  // The verdict is real, but ten cases finish in a few ms: without a floor per step the whole run lands as one frame.
  const calmRef = useRef(false)
  const submit = useCallback(async () => {
    if (busy.current) return
    busy.current = true
    setArmed(true)
    dispatch({ stage: 'start' })
    window.dispatchEvent(new CustomEvent(JUDGE_EVENT, { detail: { stage: 'start' } }))
    try {
      let box: JudgeSandbox
      try {
        // The frame is mounted by `armed`; wait one tick for its ref.
        await new Promise((r) => setTimeout(r, 0))
        box = await getSandbox()
      } catch (error) {
        const verdict: Verdict = { kind: 're', passed: 0, total: CASE_COUNT, caseNo: null, message: (error as Error).message, infra: true }
        dispatch({ stage: 'verdict', verdict })
        setAnnounce(verdictLabel(verdict))
        return
      }
      const verdict = await runJudge({ sandbox: box, code: codeRef.current, onEvent: (event) => { if (alive.current) { dispatch(event); window.dispatchEvent(new CustomEvent(JUDGE_EVENT, { detail: event })) } }, hold: calmRef.current ? undefined : hold, onSandboxError: resetSandbox })
      if (alive.current) setAnnounce(verdict.kind === 'wa' ? `${verdictLabel(verdict)}, 케이스 ${verdict.caseNo}` : verdictLabel(verdict))
    } finally {
      busy.current = false
    }
  }, [getSandbox, resetSandbox])

  // Once per visit, when the panel is mostly in view, the page runs the real judge by itself: the code is revealed line by line,
  // then the ten cases execute and their bars grow as the results arrive. Not a recording; the same path as the submit button.
  useEffect(() => {
    const el = root.current
    if (!auto || !el || typeof IntersectionObserver === 'undefined') return
    try { if (sessionStorage.getItem(AUTO_KEY)) return } catch { /* storage blocked: run once per mount */ }
    let timer = 0
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return
      io.disconnect()
      try { sessionStorage.setItem(AUTO_KEY, '1') } catch { /* ignore */ }
      setReveal(true)
      timer = window.setTimeout(() => { setReveal(false); if (alive.current) void submit() }, 760)
    }, { threshold: 0.6 })
    io.observe(el)
    return () => { io.disconnect(); window.clearTimeout(timer) }
  }, [auto, submit])

  const submitted = panel.submissions > 0
  const calm = useCalm()
  useEffect(() => { calmRef.current = calm }, [calm])
  const measured = panel.cases.filter((c) => c.state === 'ok').map((c) => c.ms ?? 0)
  // One shared scale for every bar of a run: the slowest case fills the track.
  const scale = Math.max(0.1, ...measured)
  const sumLine = panel.verdict?.kind === 'ac' ? `합계 ${fmtMs(panel.verdict.sumMs)} ms · 최대 ${fmtMs(panel.verdict.maxMs)} ms` : measured.length ? `지금까지 ${fmtMs(measured.reduce((a, b) => a + b, 0))} ms` : '막대는 케이스마다 잰 시간이며, 가장 느린 케이스가 칸을 채웁니다.'
  const breakIt = () => {
    const next = mutate('wa')
    setCode(next)
    const line = next.split('\n').findIndex((l) => l.includes(MUTATIONS.wa.to)) + 1
    setChange(`${line}번째 줄의 ${MUTATIONS.wa.from} 를 ${MUTATIONS.wa.to} 로 바꿨습니다. 제출하면 결과가 달라지는지 직접 확인해 보세요.`)
    editorBox.current?.querySelector('textarea')?.focus()
  }

  return (
    <div className={`${p}-judge`} ref={root} data-reveal={reveal || undefined} data-state={panel.running ? 'run' : submitted ? 'done' : 'ready'} onFocusCapture={() => setArmed(true)} onPointerDownCapture={() => setArmed(true)}>
      <div className={`${p}-judge__bar`}>
        <code>solution.js</code>
        <Link className={`${p}-judge__prob`} to={numberedProblemPath(LIVE_PROBLEM_NUMBER)}><code>{LIVE_PROBLEM_NUMBER}</code><span>가장 긴 증가하는 부분 수열</span></Link>
        <span className={`${p}-judge__tools`}>
          <button type="button" className={`${p}-btn`} onClick={breakIt} disabled={code !== STARTER || panel.running}>틀리게 만들어 보기</button>
          <button type="button" className={`${p}-btn`} onClick={() => { setCode(STARTER); setChange('') }} disabled={code === STARTER || panel.running}>원래대로</button>
          <button type="button" className={`${p}-btn ${p}-btn--go`} onClick={() => void submit()} disabled={panel.running}>제출 <kbd>{modifier} ↵</kbd></button>
        </span>
      </div>
      <div className={`${p}-judge__body`} data-calm={calm || undefined}>
        <div className={`${p}-judge__editor`} ref={editorBox}>
          <CodeEditor
            value={code}
            onChange={(value) => { setCode(value); setChange('') }}
            onSubmit={() => void submit()}
            label="JavaScript 코드 편집기. 입력은 input(), 출력은 console.log. Esc 다음 Tab으로 편집기를 벗어납니다."
          />
        </div>
        <div className={`${p}-judge__panel`}>
          <p className={`${p}-judge__head`}>테스트 케이스 {CASE_COUNT}개{submitted ? ` · ${panel.submissions}번째 제출` : ''}</p>
          <ol className={`${p}-cases`}>
            {panel.cases.map((c, i) => (
              <li key={i} className={`${p}-case`} data-c={c.state}>
                <b>{i + 1}</b><span>N={CASE_SIZES[i].toLocaleString('ko-KR')}</span>
                <em className={`${p}-bar`}><i style={{ '--w': c.state === 'ok' ? Math.max(0.02, (c.ms ?? 0) / scale) : 0 } as CSSProperties} /></em>
                <code>{caseText(c)}</code>
              </li>
            ))}
          </ol>
          <p className={`${p}-judge__sum`}>{sumLine}</p>
          <p className={`${p}-judge__verdict`} data-v={panel.verdict?.kind}>{verdictLine(panel.verdict, `제출하면 이 브라우저 안에서 채점합니다. 케이스당 ${TIME_LIMIT_MS.toLocaleString('ko-KR')} ms.`)}</p>
        </div>
      </div>
      {change && <p className={`${p}-judge__change`}>{change}</p>}
      <div className={`${p}-sr`} role="status" aria-live="polite">{announce}</div>
      {armed && (
        <iframe key={frameKey} ref={frame} className={`${p}-judge__frame`} title="채점 샌드박스 (화면에 보이지 않음)" aria-hidden="true" tabIndex={-1} sandbox={SANDBOX_ATTRIBUTE} src={SANDBOX_URL} onLoad={() => loaded.current.resolve()} />
      )}
    </div>
  )
}
