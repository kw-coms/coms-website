import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, X } from 'lucide-react'
import { useCalm } from '../../../../hooks/useCalm'
import { JudgeTierBadge } from '../JudgeTierBadge'
import { numberedProblemPath } from '../problemNumbers'
import CodeEditor from './CodeEditor'
import { CASE_COUNT, LIVE_PROBLEM_NUMBER, STARTER, mutate, type MutationKey } from './judgeCases'
import { connectSandbox, SANDBOX_ATTRIBUTE, SANDBOX_URL, type JudgeSandbox } from './judgeSandbox'
import { runJudge, type JudgeEvent } from './runJudge'
import { firstDifference, tokens, TIME_LIMIT_MS, verdictLabel, VERDICT_LABEL, type Verdict } from './judgeVerdict'
import { useInView } from './useInView'
import './live-judge.css'

type StageState = 'idle' | 'run' | 'ok' | 'bad' | 'skip'
type CaseState = 'idle' | 'run' | 'ok' | 'bad' | 'tle' | 'ole' | 're' | 'skip'
type Panel = { compile: StageState; compileMs?: number; sandbox: StageState; sandboxMs?: number; cases: { state: CaseState; ms?: number }[]; verdict: Verdict | null; running: boolean }
type Action = JudgeEvent | { stage: 'reset' } | { stage: 'start' }

const idlePanel = (): Panel => ({ compile: 'idle', sandbox: 'idle', cases: Array.from({ length: CASE_COUNT }, () => ({ state: 'idle' as CaseState })), verdict: null, running: false })

function reduce(panel: Panel, action: Action): Panel {
  switch (action.stage) {
    case 'reset': return idlePanel()
    case 'start': return { ...idlePanel(), running: true }
    case 'compile': return { ...panel, compile: action.state, compileMs: action.ms }
    case 'sandbox': return { ...panel, sandbox: action.state, sandboxMs: action.ms }
    case 'case': return { ...panel, cases: panel.cases.map((c, i) => (i === action.index ? { state: action.state, ms: action.ms } : c)) }
    case 'verdict': return { ...panel, verdict: action.verdict, running: false }
  }
}

const fmtMs = (v: number) => (v < 0.05 ? '<0.1' : v < 10 ? v.toFixed(1) : String(Math.round(v)))
const caseText = (c: { state: CaseState; ms?: number }) => {
  switch (c.state) {
    case 'run': return '…'
    case 'ok': return `${fmtMs(c.ms ?? 0)} ms`
    case 'bad': return 'WA'
    case 'tle': return `> ${TIME_LIMIT_MS}`
    case 'ole': return 'OLE'
    case 're': return 'RE'
    default: return '—'
  }
}
const stageText = (state: StageState, ms?: number, running = '') => {
  if (state === 'run') return running
  if (state === 'ok') return ms === undefined ? '완료' : `${fmtMs(ms)} ms`
  if (state === 'bad') return '실패'
  if (state === 'skip') return '건너뜀'
  return '대기'
}
const clip = (text: string, n = 56) => (text.length > n ? `${text.slice(0, n)}…` : text)

function DiffLine({ label, text, at }: { label: string; text: string; at: number }) {
  // The verdict already keeps only the start of a long output; cut again so a huge string never reaches the splitter.
  const parts = tokens(text.slice(0, 4000))
  return (
    <>
      <dt>{label}</dt>
      <dd>{parts.length === 0 ? '(출력 없음)' : clip(parts.join(' ')).split(' ').map((part, i, all) => (
        <span key={i}>{i === at ? <mark>{part}</mark> : part}{i < all.length - 1 ? ' ' : ''}</span>
      ))}</dd>
    </>
  )
}

function VerdictView({ verdict }: { verdict: Verdict | null }) {
  if (!verdict) return <p className="lj-v-idle">제출하면 이 자리에 결과가 나옵니다.</p>
  const word = (
    <div className="lj-v-word" data-v={verdict.kind}>
      {verdict.kind === 'ac' ? <Check size={32} strokeWidth={3} aria-hidden="true" /> : <X size={28} strokeWidth={3} aria-hidden="true" />}
      {verdictLabel(verdict)}
    </div>
  )
  switch (verdict.kind) {
    case 'ac': return <>{word}<div className="lj-v-meta"><div>최대 <b>{fmtMs(verdict.maxMs)} ms</b></div><div>합계 <b>{fmtMs(verdict.sumMs)} ms</b></div><div>케이스 <b>{verdict.passed} / {verdict.total}</b></div></div></>
    case 'wa': {
      const at = firstDifference(verdict.expected, verdict.got)
      return <>{word}<dl className="lj-v-diff"><DiffLine label="기대" text={verdict.expected} at={at} /><DiffLine label="출력" text={verdict.got} at={at} /></dl>
        <div className="lj-v-meta"><div>케이스 <b>{verdict.caseNo}</b></div><div>통과 <b>{verdict.passed} / {verdict.total}</b></div></div></>
    }
    case 'tle': return <>{word}<p className="lj-v-msg">케이스 {verdict.caseNo}: {TIME_LIMIT_MS.toLocaleString('ko-KR')} ms 안에 끝나지 않아 실행기를 강제로 종료했습니다.</p><div className="lj-v-meta"><div>통과 <b>{verdict.passed} / {verdict.total}</b></div></div></>
    case 'ole': return <>{word}<p className="lj-v-msg">케이스 {verdict.caseNo}: 출력이 너무 길어 실행을 멈췄습니다.</p><div className="lj-v-meta"><div>통과 <b>{verdict.passed} / {verdict.total}</b></div></div></>
    case 're': return <>{word}<p className="lj-v-msg">{verdict.message}</p><div className="lj-v-meta">{verdict.caseNo !== null && <div>케이스 <b>{verdict.caseNo}</b></div>}<div>통과 <b>{verdict.passed} / {verdict.total}</b></div></div></>
    case 'ce': return <>{word}<p className="lj-v-msg">{verdict.message}</p></>
  }
}

type ProblemInfo = { title: string; statement: string; constraints?: string; inputSpec?: string; outputSpec?: string; level: number; difficultyTier?: number }

const TRIES: { key: MutationKey | 'ok'; label: string; hint?: string }[] = [
  { key: 'wa', label: '틀리게', hint: '< → <=' },
  { key: 'tle', label: '무한 루프', hint: 'while 조건' },
  { key: 're', label: '런타임 에러', hint: '없는 값 쓰기' },
  { key: 'ce', label: '문법 오류', hint: '괄호 하나' },
  { key: 'ok', label: '원래대로' },
]

function deferred() {
  let resolve = () => {}
  const promise = new Promise<void>((r) => { resolve = r })
  return { promise, resolve }
}

// Gives each step a minimum time on screen so the stages can be read. A result that is not ready yet is never hurried or faked.
const hold = (startedAt: number, minMs: number) => new Promise<void>((resolve) => setTimeout(resolve, Math.max(0, minMs - (performance.now() - startedAt))))

export default function LiveJudge() {
  const calm = useCalm()
  const card = useRef<HTMLElement | null>(null)
  const seen = useInView(card, '0px', 0.15)
  const [code, setCode] = useState(STARTER)
  const [panel, dispatch] = useReducer(reduce, undefined, idlePanel)
  const [submissions, setSubmissions] = useState(0)
  const [pressed, setPressed] = useState<string | null>(null)
  const [problem, setProblem] = useState<ProblemInfo | null>(null)
  const [announce, setAnnounce] = useState('')
  const [readOnly, setReadOnly] = useState(false)
  const [frameKey, setFrameKey] = useState(0)
  const modifier = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'
  const frame = useRef<HTMLIFrameElement | null>(null)
  const loadedRef = useRef(deferred())
  const sandbox = useRef<Promise<JudgeSandbox> | null>(null)
  const busy = useRef(false)
  const codeRef = useRef(code)
  const calmRef = useRef(calm)
  const touched = useRef(false)
  const reveal = useRef(false)
  const alive = useRef(true)

  useEffect(() => {
    codeRef.current = code
    calmRef.current = calm
  })
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      void sandbox.current?.then((box) => box.dispose(), () => undefined)
    }
  }, [])

  // The problem's own title, tier and statement, read from the same data the problem page uses.
  useEffect(() => {
    if (!seen) return
    void import('../problems').then((m) => {
      const entry = m.findNumberedExercise(String(LIVE_PROBLEM_NUMBER))
      if (entry && alive.current) setProblem(entry.problem)
    })
  }, [seen])

  const getSandbox = useCallback(() => {
    if (!sandbox.current) {
      let timer = 0
      const attempt = Promise.race([
        loadedRef.current.promise,
        new Promise<never>((_, reject) => { timer = window.setTimeout(() => reject(new Error('격리 실행기 화면을 불러오지 못했습니다')), 6000) }),
      ]).finally(() => window.clearTimeout(timer)).then(() => {
        if (!frame.current) throw new Error('격리 실행기 화면이 없습니다')
        return connectSandbox(frame.current)
      })
      sandbox.current = attempt
      attempt.catch(() => {
        // A dead frame is replaced; the next submission starts clean.
        if (sandbox.current === attempt) {
          sandbox.current = null
          loadedRef.current = deferred()
          if (alive.current) setFrameKey((k) => k + 1)
        }
      })
    }
    return sandbox.current
  }, [])

  /** The sandbox failed mid-run: close it and put a fresh frame in for the next submission. */
  const resetSandbox = useCallback(() => {
    const dead = sandbox.current
    sandbox.current = null
    loadedRef.current = deferred()
    void dead?.then((box) => box.dispose(), () => undefined)
    if (alive.current) setFrameKey((k) => k + 1)
  }, [])

  const submit = useCallback(async (source?: string) => {
    if (busy.current) return
    busy.current = true
    const text = source ?? codeRef.current
    setSubmissions((n) => n + 1)
    dispatch({ stage: 'start' })
    try {
      let box: JudgeSandbox
      try { box = await getSandbox() } catch (error) {
        const verdict: Verdict = { kind: 're', passed: 0, total: CASE_COUNT, caseNo: null, message: (error as Error).message, infra: true }
        dispatch({ stage: 'sandbox', state: 'bad' })
        dispatch({ stage: 'verdict', verdict })
        setAnnounce(verdictLabel(verdict))
        return
      }
      const verdict = await runJudge({
        sandbox: box,
        code: text,
        onEvent: (event) => { if (alive.current) dispatch(event) },
        hold: calmRef.current ? undefined : hold,
        onSandboxError: resetSandbox,
      })
      if (alive.current) setAnnounce(verdict.kind === 'wa' ? `${VERDICT_LABEL.wa}, 케이스 ${verdict.caseNo}` : verdictLabel(verdict))
    } finally {
      busy.current = false
    }
  }, [getSandbox, resetSandbox])

  // First view: the code is written out, then judged. Touching the editor first cancels the show and leaves the code to the visitor.
  useEffect(() => {
    if (!seen) return
    let cancelled = false
    const run = async () => {
      if (calmRef.current) { await submit(STARTER); return }
      setCode('')
      setReadOnly(true)
      await new Promise((r) => setTimeout(r, 650))
      const step = Math.ceil(STARTER.length / 70)
      for (let i = step; !cancelled && !touched.current; i = Math.min(STARTER.length, i + step)) {
        setCode(STARTER.slice(0, i))
        if (i >= STARTER.length) break
        await new Promise((r) => requestAnimationFrame(() => r(null)))
      }
      if (cancelled) return
      setReadOnly(false)
      if (touched.current) { setCode(STARTER); return }
      await new Promise((r) => setTimeout(r, 350))
      if (!cancelled) await submit(STARTER)
    }
    void run()
    return () => { cancelled = true; setReadOnly(false) }
  }, [seen, submit])

  const tryEdit = (key: MutationKey | 'ok') => {
    if (busy.current) return
    touched.current = true
    reveal.current = true
    const next = key === 'ok' ? STARTER : mutate(key)
    setCode(next)
    setPressed(key === 'ok' ? null : key)
    void submit(next)
  }

  const manualSubmit = () => { touched.current = true; reveal.current = true; void submit() }
  const verdictKind = panel.verdict?.kind
  const verdictBox = useRef<HTMLDivElement | null>(null)
  // On a short window the verdict sits below the fold: bring it up just enough to be seen (nothing moves when it is already visible).
  // Only for a run the visitor started: the first-view demo must not pull the page back from wherever they have scrolled to.
  useEffect(() => {
    if (!panel.verdict || !reveal.current) return
    reveal.current = false
    verdictBox.current?.scrollIntoView({ block: 'nearest', behavior: calmRef.current ? 'auto' : 'smooth' })
  }, [panel.verdict])
  const tierProblem = useMemo(() => (problem ? { level: problem.level, difficultyTier: problem.difficultyTier } : null), [problem])

  return (
    <section className="lj-section" aria-label="브라우저 채점기">
    <figure className="lj zone-island" ref={card} aria-label={`브라우저 안에서 실제로 돌아가는 채점기. ${LIVE_PROBLEM_NUMBER}번 ${problem?.title ?? ''} JavaScript 풀이를 고쳐서 제출할 수 있습니다`}>
      <div className="lj-bar">
        <code className="lj-tab">solution.js</code>
        <Link className="lj-prob" to={numberedProblemPath(LIVE_PROBLEM_NUMBER)}>
          <code>{LIVE_PROBLEM_NUMBER}</code>
          <span>{problem?.title ?? '문제 불러오는 중'}</span>
          {tierProblem && <JudgeTierBadge problem={tierProblem} />}
        </Link>
        <span className="lj-right">
          <span className="lj-lang">JavaScript</span>
          <button type="button" className="lj-submit" onClick={manualSubmit} disabled={panel.running || readOnly}>
            제출 <kbd>{modifier} ↵</kbd>
          </button>
        </span>
      </div>
      <p className="lj-stmt">
        <b>{problem?.statement ?? ' '}</b>
        {problem?.constraints && <span><code>제한 조건</code>{problem.constraints}</span>}
        {problem?.inputSpec && <span><code>입력</code>{problem.inputSpec}</span>}
        {problem?.outputSpec && <span><code>출력</code>{problem.outputSpec}</span>}
      </p>
      <div className="lj-main">
        <div className="lj-edwrap">
          <CodeEditor
            value={code}
            readOnly={readOnly}
            onChange={(value) => { setCode(value); setPressed(null) }}
            onSubmit={manualSubmit}
            onTouch={() => { touched.current = true }}
            label="JavaScript 코드 편집기. 입력은 input(), 출력은 console.log. Esc 다음 Tab으로 편집기를 벗어납니다."
          />
          <div className="lj-edstat">
            <span className="lj-live"><i aria-hidden="true" />이 브라우저의 채점기</span>
            <code>input() 으로 읽고 console.log 로 씁니다</code>
            <code className="lj-r">Esc, Tab: 편집기 벗어나기</code>
          </div>
        </div>

        <div className="lj-panel">
          <div className="lj-panel-h">채점<code>{submissions ? `이 브라우저의 ${submissions}번째 제출` : '제출 대기'}</code></div>
          <ol className="lj-stages">
            <li data-s={panel.compile}>
              <code className="lj-no">01</code><span className="lj-nm">컴파일</span>
              <code className="lj-st">{panel.compile === 'run' && <i className="lj-spin" aria-hidden="true" />}{stageText(panel.compile, panel.compileMs, '구문 분석')}</code>
              <code className="lj-sub">new Function() 구문 분석</code>
            </li>
            <li data-s={panel.sandbox}>
              <code className="lj-no">02</code><span className="lj-nm">샌드박스</span>
              <code className="lj-st">{panel.sandbox === 'run' && <i className="lj-spin" aria-hidden="true" />}{stageText(panel.sandbox, panel.sandboxMs, '격리 중')}</code>
              <span className="lj-chips"><span>격리된 iframe</span><span>케이스마다 새 Worker</span><span>{TIME_LIMIT_MS.toLocaleString('ko-KR')} ms 제한</span></span>
            </li>
            <li data-s={panel.verdict ? (panel.cases.some((c) => c.state === 'bad' || c.state === 'tle' || c.state === 'ole' || c.state === 're') ? 'bad' : panel.compile === 'bad' ? 'skip' : 'ok') : panel.cases.some((c) => c.state !== 'idle') ? 'run' : 'idle'}>
              <code className="lj-no">03</code><span className="lj-nm">테스트 케이스</span>
              <code className="lj-st">{panel.cases.filter((c) => c.state === 'ok').length} / {CASE_COUNT}</code>
              <div className="lj-cases">
                {panel.cases.map((c, i) => (
                  <div key={i} className="lj-cc" data-c={c.state}><b>{i + 1}</b><i>{caseText(c)}</i></div>
                ))}
              </div>
            </li>
          </ol>
          <div className="lj-verdict" data-v={verdictKind} ref={verdictBox}><VerdictView verdict={panel.verdict} /></div>
        </div>
      </div>
      <div className="lj-sr" role="status" aria-live="polite">{announce}</div>
      {seen && (
        <iframe
          key={frameKey}
          ref={frame}
          className="lj-frame"
          title="채점 샌드박스 (화면에 보이지 않음)"
          aria-hidden="true"
          tabIndex={-1}
          sandbox={SANDBOX_ATTRIBUTE}
          src={SANDBOX_URL}
          onLoad={() => loadedRef.current.resolve()}
        />
      )}
    </figure>
      <div className="lj-try" role="group" aria-label="코드를 바꿔 보기">
        <span className="lj-lbl">한 글자 바꿔서 직접 확인</span>
        {TRIES.map(({ key, label, hint }) => (
          <button key={key} type="button" className="lj-chip" data-try={key} aria-pressed={pressed === key} onClick={() => tryEdit(key)} disabled={panel.running || readOnly}>
            {label}{hint && <small>{hint}</small>}
          </button>
        ))}
      </div>
      <p className="lj-note">이 화면의 JavaScript는 지금 이 브라우저 안에서 실제로 채점됩니다. 회원 제출은 동아리 채점 서버에서 돌아갑니다.</p>
    </section>
  )
}
