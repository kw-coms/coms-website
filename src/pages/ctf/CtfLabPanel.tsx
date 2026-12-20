import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { CircleAlert, CircleCheck, CirclePause, Clock, Copy, ExternalLink, FlaskConical, Hourglass, LoaderCircle, LogIn, Play, RotateCcw, Square, Timer, TriangleAlert, Wrench, WifiOff } from 'lucide-react'
import { currentCtfLab, probeCtfLab, startCtfLab, stopCtfLab } from '../../services/ctfLabApi'
import {
  LAB_IDLE_MS, LAB_LIFETIME_MS, LAB_URGENT_MS, classifyLabError, formatRemaining, idleEndsAt, labPath, labRunKey, loadRun,
  retryText, saveRun, speakRemaining, type LabError, type LabRun,
} from './ctfLabs'

type Phase = 'checking' | 'idle' | 'starting' | 'running' | 'stopping' | 'ended' | 'off'
type EndedBy = 'expired' | 'idle' | 'stopped'
export type CtfLabApi = {
  start: typeof startCtfLab
  stop: typeof stopCtfLab
  probe: typeof probeCtfLab
  /** Only the launch view asks the server for the member's running lab. */
  current?: typeof currentCtfLab
}
const realApi: CtfLabApi = { start: startCtfLab, stop: stopCtfLab, probe: probeCtfLab }
const PROBE_RETRY_MS = 10_000
const PROBE_PAUSE_MS = 5_000

const CHIP: Record<Exclude<Phase, 'off'>, { label: string; icon: typeof Play }> = {
  checking: { label: '확인 중', icon: LoaderCircle },
  idle: { label: '꺼져 있음', icon: CirclePause },
  starting: { label: '시작하는 중', icon: LoaderCircle },
  running: { label: '실행 중', icon: CircleCheck },
  stopping: { label: '끄는 중', icon: LoaderCircle },
  ended: { label: '끝남', icon: Hourglass },
}
const ENDED_TEXT: Record<EndedBy, string> = {
  expired: '60분 사용 시간이 다 되어 실습 환경이 꺼졌어요.',
  idle: '15분 동안 쓰지 않아 실습 환경이 꺼졌어요.',
  stopped: '실습 환경을 껐어요.',
}

export function ErrorNote({ error, retryLeftSec }: { error: LabError; retryLeftSec: number }) {
  const Icon = error.kind === 'network' ? WifiOff : error.kind === 'login' || error.kind === 'members' ? LogIn : CircleAlert
  const retry = retryLeftSec > 0 ? retryText(retryLeftSec) : ''
  return <div className="ctf-lab-error" role="alert" data-kind={error.kind}>
    <Icon size={18} aria-hidden="true" />
    <div>
      <strong>{error.title}</strong>
      <p>{error.hint}{retry && ` ${retry}`}</p>
      {error.kind === 'login' && <Link className="ui-btn ui-btn--secondary" to="/login">로그인하러 가기</Link>}
    </div>
  </div>
}

/** A live lab on a CTF problem: start it, open it from its stable address (`/study/ctf/<ref>/lab`) in a tab of its own, stop it. Flags still go through the page's own submit form. */
export default function CtfLabPanel({ labId, owner, challengeRef, api = realApi }: { labId: string; owner: string; challengeRef: string | number; api?: CtfLabApi }) {
  // A remembered run already past its lifetime is not worth asking the server about.
  const [saved] = useState(() => { const run = loadRun(owner, labId); return run && run.expiresAt > Date.now() ? run : null })
  const [phase, setPhase] = useState<Phase>(saved ? 'checking' : 'idle')
  const [run, setRun] = useState<LabRun | null>(saved)
  const [error, setError] = useState<LabError | null>(null)
  const [endedBy, setEndedBy] = useState<EndedBy>('stopped')
  const [now, setNow] = useState(() => Date.now())
  const [retryUntil, setRetryUntil] = useState(0)
  // `n` counts clicks: a new value remounts the message, so the same text is announced again.
  const [copied, setCopied] = useState<{ ok: boolean; n: number } | null>(null)
  const addressId = useId()
  const probing = useRef(false)
  const nextProbe = useRef(0)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  const finish = useCallback((by: EndedBy, persist = true) => {
    if (persist) saveRun(owner, labId, null)
    setRun(null)
    setEndedBy(by)
    setPhase('ended')
  }, [owner, labId])

  // The server lists the lab, so a 404 here means the flag was switched off while the page was open.
  const turnOff = useCallback(() => { saveRun(owner, labId, null); setRun(null); setPhase('off') }, [owner, labId])

  // Check the server's view: after a reload, and whenever the page's own idea of a limit reaches zero.
  // `persist: false` is for a record another tab wrote: this tab only looks, it never writes back (a write would wake that tab's listener, which would write back, and so on).
  const check = useCallback(async (current: LabRun, { persist = true } = {}) => {
    if (probing.current) return
    probing.current = true
    try {
      await api.probe(current.id)
      if (!alive.current) return
      const at = Date.now()
      // A request that went through is activity for the idle limit; the lifetime limit never moves.
      const next = { ...current, activityAt: at }
      if (persist) saveRun(owner, labId, next)
      setRun(next)
      setError(null)
      // A browser clock ahead of the server's would otherwise ask again every second while the server keeps saying yes.
      nextProbe.current = at + PROBE_PAUSE_MS
      setPhase('running')
    } catch (failure) {
      if (!alive.current) return
      const status = (failure as { status?: number } | null)?.status
      if (status === 401 || status === 404) {
        // 401 is how the server says this instance has ended (a lost session is renewed or announced by the API client first); 404 is gone.
        setError(null)
        finish(Date.now() >= current.expiresAt ? 'expired' : 'idle', persist)
      } else {
        // Network trouble or a 5xx: the server could not answer, which says nothing about the lab. Keep it on screen and ask again shortly.
        nextProbe.current = Date.now() + PROBE_RETRY_MS
        setError(classifyLabError({ isNetworkError: true }))
        setPhase('running')
      }
    } finally {
      probing.current = false
    }
  }, [api, owner, labId, finish])

  useEffect(() => {
    if (!saved) return
    const timer = setTimeout(() => void check(saved), 0)
    return () => clearTimeout(timer)
    // Once, on mount: `check` is stable for this member and lab.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The panel's latest phase and run, for the storage listener (which is registered once).
  const live = useRef({ phase, run })
  useEffect(() => { live.current = { phase, run } })

  // The lab is also started and stopped from its own address page, in another tab: follow that tab's change without a reload.
  // This path only reads: it never calls saveRun, so two open panels cannot keep waking each other.
  useEffect(() => {
    const key = labRunKey(owner, labId)
    const onStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== key) return
      // This tab's own start or stop is still in flight: its answer decides.
      if (live.current.phase === 'starting' || live.current.phase === 'stopping') return
      const next = loadRun(owner, labId)
      setCopied(null)
      setError(null)
      if (!next) { setRun(null); setPhase('idle'); return }
      // The same instance with new times (the other tab's own check): adopt them, nothing to ask.
      if (live.current.run?.id === next.id) { setRun(next); return }
      setRun(next)
      setPhase((current) => (current === 'running' ? current : 'checking'))
      void check(next, { persist: false })
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [owner, labId, check])

  // The copy message goes away by itself.
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(null), 3000)
    return () => clearTimeout(timer)
  }, [copied])

  useEffect(() => {
    if (phase !== 'running' && retryUntil <= Date.now()) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [phase, retryUntil])

  // Either limit reaching zero refreshes the state from the server.
  useEffect(() => {
    if (phase !== 'running' || !run) return
    if (now >= idleEndsAt(run) && now >= nextProbe.current) void check(run)
  }, [now, phase, run, check])

  const start = async () => {
    const previous = run
    setError(null)
    setCopied(null)
    setPhase('starting')
    try {
      const instance = await api.start(labId)
      if (!alive.current) return
      if (labPath(instance.id) === null || !Number.isFinite(instance.expiresAt)) throw new Error('bad lab answer')
      const at = Date.now()
      const next = { id: instance.id, expiresAt: instance.expiresAt, activityAt: at }
      saveRun(owner, labId, next)
      setRun(next)
      setNow(at)
      setPhase('running')
    } catch (failure) {
      if (!alive.current) return
      const info = classifyLabError(failure)
      if (info.kind === 'disabled') { turnOff(); return }
      const at = Date.now()
      setNow(at)
      if (info.retryAfterSec) setRetryUntil(at + info.retryAfterSec * 1000)
      setError(info)
      // A refused restart keeps the lab that is still running (the server rolls the refused start back).
      setPhase(previous ? 'running' : 'idle')
    }
  }

  const stop = async () => {
    if (!run) return
    setError(null)
    setCopied(null)
    setPhase('stopping')
    try {
      await api.stop(labId, run.id)
      if (alive.current) finish('stopped')
    } catch (failure) {
      if (!alive.current) return
      const info = classifyLabError(failure)
      // 404: the server no longer has it running, which is what stop wanted.
      if (info.kind === 'disabled') finish('stopped')
      else { setError(info); setPhase('running') }
    }
  }

  const copy = async (text: string) => {
    let ok = true
    try { await navigator.clipboard.writeText(text) } catch { ok = false }
    if (alive.current) setCopied((current) => ({ ok, n: (current?.n ?? 0) + 1 }))
  }

  if (phase === 'off') {
    return <p className="ctf-lab-off" role="note"><Wrench size={16} aria-hidden="true" />실습 준비 중 <span>이 문제의 실습 환경은 아직 열리지 않았어요.</span></p>
  }

  const chip = CHIP[phase]
  const busy = phase === 'checking' || phase === 'starting' || phase === 'stopping'
  const retryLeftSec = Math.max(0, Math.ceil((retryUntil - now) / 1000))
  const waiting = retryLeftSec > 0
  const startLabel = phase === 'running' ? '다시 시작' : phase === 'ended' ? '다시 시작하기' : '실습 시작'
  // The lab's own address changes with every start; this one always leads to the running lab.
  const stable = `${window.location.origin}/study/ctf/${encodeURIComponent(String(challengeRef))}/lab`
  const address = run ? labPath(run.id) : null
  const left = run ? Math.max(0, run.expiresAt - now) : 0
  const idleLeft = run ? Math.max(0, idleEndsAt(run) - now) : 0
  const urgent = phase === 'running' && Math.min(left, idleLeft) <= LAB_URGENT_MS

  return <section className="ctf-lab" aria-labelledby="ctf-lab-h" data-phase={phase}>
    <header className="ctf-lab-head">
      <h2 id="ctf-lab-h"><FlaskConical size={18} aria-hidden="true" />실습 환경</h2>
      <p className="ctf-lab-chip" role="status" data-phase={phase}>
        <chip.icon size={14} aria-hidden="true" className={busy ? 'ctf-lab-spin' : undefined} />{chip.label}
      </p>
    </header>

    {phase === 'idle' && <p className="ctf-lab-lead">문제용 가상 서버를 내 전용으로 띄워요. 한 번에 하나, 최대 60분 쓸 수 있고 15분 동안 안 쓰면 꺼져요.</p>}
    {phase === 'ended' && <p className="ctf-lab-lead">{ENDED_TEXT[endedBy]} 필요하면 새로 시작할 수 있어요. 끝난 뒤 10분 안에는 찾은 플래그를 제출할 수 있어요.</p>}
    {(phase === 'starting' || phase === 'checking') && <p className="ctf-lab-lead">{phase === 'starting' ? '실습 환경을 준비하는 중이에요. 보통 몇 초 걸려요.' : '실행 중인 실습 환경을 확인하는 중이에요.'}</p>}

    {error && <ErrorNote error={error} retryLeftSec={retryLeftSec} />}

    {(phase === 'running' || phase === 'stopping') && run && address && <>
      <div className="ctf-lab-clock" data-urgent={urgent || undefined}>
        <div className="ctf-lab-meter">
          <span className="ctf-lab-meter-label"><Clock size={16} aria-hidden="true" />전체 남은 시간</span>
          <strong role="timer" aria-live="off" aria-label={`전체 남은 시간 ${speakRemaining(left)}`}>{formatRemaining(left)}</strong>
          <span className="ctf-lab-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, (left / LAB_LIFETIME_MS) * 100)}%` }} /></span>
          <small>최대 60분</small>
        </div>
        <div className="ctf-lab-meter">
          <span className="ctf-lab-meter-label"><Timer size={16} aria-hidden="true" />안 쓰면 꺼짐</span>
          <strong role="timer" aria-live="off" aria-label={`안 쓰면 꺼질 때까지 ${speakRemaining(idleLeft)}`}>{formatRemaining(idleLeft)}</strong>
          <span className="ctf-lab-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, (idleLeft / LAB_IDLE_MS) * 100)}%` }} /></span>
          <small>15분 · 대략</small>
        </div>
        {urgent && <p className="ctf-lab-urgent"><TriangleAlert size={16} aria-hidden="true" />곧 꺼져요. 찾은 플래그가 있으면 먼저 제출하세요.</p>}
      </div>
      <div className="ctf-lab-address">
        <label htmlFor={addressId}>실습 주소</label>
        <div className="ctf-lab-addr-row">
          <input id={addressId} type="text" readOnly value={stable} onFocus={(event) => event.currentTarget.select()} />
          <button type="button" className="ui-btn ui-btn--secondary" onClick={() => void copy(stable)}><Copy size={16} aria-hidden="true" />주소 복사</button>
        </div>
        <p className="ctf-lab-copied" role="status">{copied && <span key={copied.n}>{copied.ok ? <><CircleCheck size={14} aria-hidden="true" />주소를 복사했어요.</> : <><CircleAlert size={14} aria-hidden="true" />복사하지 못했어요. 주소를 선택해서 직접 복사해 주세요.</>}</span>}</p>
      </div>
      <div className="ctf-lab-actions">
        <a className="ui-btn ui-btn--primary" href={stable} target="_blank" rel="noopener noreferrer"><ExternalLink size={16} aria-hidden="true" />새 탭에서 열기<span className="sr-only"> (새 탭)</span></a>
        <button type="button" className="ui-btn ui-btn--secondary" onClick={() => void start()} disabled={busy || waiting}><RotateCcw size={16} aria-hidden="true" />다시 시작</button>
        <button type="button" className="ui-btn ui-btn--secondary ctf-lab-stop" onClick={() => void stop()} disabled={busy}><Square size={16} aria-hidden="true" />{phase === 'stopping' ? '끄는 중…' : '중지'}</button>
      </div>
      <p className="ctf-lab-note">일부러 취약하게 만든 연습용 서버예요. 이 사이트의 로그인 정보는 이 화면에서 보이지 않아요. 찾은 플래그는 아래에서 제출하세요.</p>
    </>}

    {(phase === 'idle' || phase === 'ended' || phase === 'starting') && <div className="ctf-lab-actions">
      <button type="button" className="ui-btn ui-btn--primary" onClick={() => void start()} disabled={busy || waiting}>
        {phase === 'starting' ? <LoaderCircle size={16} aria-hidden="true" className="ctf-lab-spin" /> : phase === 'ended' ? <RotateCcw size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
        {phase === 'starting' ? '시작하는 중…' : startLabel}
      </button>
    </div>}
  </section>
}
