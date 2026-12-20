import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { FlaskConical, LoaderCircle, Play } from 'lucide-react'
import PageHeading from '../../components/PageHeading'
import { currentCtfLab, probeCtfLab, startCtfLab, stopCtfLab } from '../../services/ctfLabApi'
import { ErrorNote, type CtfLabApi } from './CtfLabPanel'
import { classifyLabError, labPath, loadRun, saveRun, validLabId, type LabError } from './ctfLabs'

const realApi: CtfLabApi = { start: startCtfLab, stop: stopCtfLab, probe: probeCtfLab, current: currentCtfLab }
/** Asking the server which lab is running never waits longer than this. */
const CHECK_MS = 10_000
const TIMED_OUT = new Error('lab check timed out')
const goTo = (path: string) => window.location.replace(path)

type LaunchViewProps = { owner: string; labId: string; number?: number; title: string; problem: string; api?: CtfLabApi; go?: (path: string) => void; labTitle?: (labId: string) => string | undefined; checkMs?: number }

/** The start card, for one member and one lab: remount it (key `${owner}:${labId}`) when either changes, so nothing carries over. */
export function CtfLabLaunchView({ owner, labId, number, title, problem, api = realApi, go = goTo, labTitle, checkMs = CHECK_MS }: LaunchViewProps) {
  const headingId = useId()
  // Read once: a remembered run is asked about first, and only a blank owner skips storage (loadRun returns null for it).
  const [run] = useState(() => loadRun(owner, labId))
  const [checked, setChecked] = useState(false)
  // Another lab of this member is running; or the check could not be answered (`attempt` counts the member's retries).
  const [other, setOther] = useState<string | null>(null)
  const [unchecked, setUnchecked] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [starting, setStarting] = useState(false)
  const [off, setOff] = useState(false)
  const [error, setError] = useState<LabError | null>(null)
  const [retryUntil, setRetryUntil] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  // Before the start screen: the remembered run first (cheap, and it keeps a lab open in this browser), then the server's own
  // answer for this member, which also finds a lab started on another device. The check always ends, answered or not.
  useEffect(() => {
    if (!owner) return
    let live = true
    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(), checkMs)
    const within = <T,>(pending: Promise<T>) => new Promise<T>((resolve, reject) => {
      // A listener added after the abort never fires: a check that starts late must fail at once, not wait forever.
      if (abort.signal.aborted) return reject(TIMED_OUT)
      abort.signal.addEventListener('abort', () => reject(TIMED_OUT), { once: true })
      pending.then(resolve, reject)
    })
    const settle = (change: () => void) => { if (live) { change(); setChecked(true) } }
    const check = async () => {
      const path = attempt === 0 && run ? labPath(run.id) : null
      if (run && path) {
        try {
          await within(api.probe(run.id, abort.signal))
          if (live) go(path)
          return
        } catch (failure) {
          // A newer check or an unmount owns storage and state now.
          if (!live) return
          const status = (failure as { status?: number } | null)?.status
          // 401/404: the instance has ended. Anything else says nothing about the lab, so the record stays and the member can still start one.
          if (failure === TIMED_OUT) return settle(() => setUnchecked(true))
          if (status !== 401 && status !== 404) return settle(() => { setError(classifyLabError({ isNetworkError: true })); setUnchecked(true) })
          saveRun(owner, labId, null)
        }
      }
      try {
        const found = api.current ? await within(api.current(abort.signal)) : null
        if (!live) return
        const foundPath = found ? labPath(found.id) : null
        if (found && (foundPath === null || !Number.isFinite(found.expiresAt) || !validLabId(found.labId))) throw new Error('bad lab answer')
        if (found && foundPath && found.labId === labId) {
          saveRun(owner, labId, { id: found.id, expiresAt: found.expiresAt, activityAt: Date.now() })
          if (live) go(foundPath)
          return
        }
        // One running lab per member: a record of this lab is stale whenever the server names none, or another one.
        saveRun(owner, labId, null)
        settle(() => setOther(found ? found.labId : null))
      } catch (failure) {
        if ((failure as { status?: number } | null)?.status === 404) return settle(() => setOff(true))
        settle(() => setUnchecked(true))
      }
    }
    void check()
    return () => { live = false; clearTimeout(timer); abort.abort() }
  }, [api, go, owner, labId, run, attempt, checkMs])

  const recheck = () => { setChecked(false); setUnchecked(false); setError(null); setAttempt((count) => count + 1) }

  useEffect(() => {
    if (retryUntil <= Date.now()) return
    const timer = setInterval(() => {
      const at = Date.now()
      setNow(at)
      if (at >= retryUntil) clearInterval(timer)
    }, 1000)
    return () => clearInterval(timer)
  }, [retryUntil])

  const start = async () => {
    if (!owner) return
    setError(null)
    setRetryUntil(0)
    setStarting(true)
    try {
      const instance = await api.start(labId)
      if (!alive.current) return
      const path = labPath(instance.id)
      if (path === null || !Number.isFinite(instance.expiresAt)) throw new Error('bad lab answer')
      saveRun(owner, labId, { id: instance.id, expiresAt: instance.expiresAt, activityAt: Date.now() })
      go(path)
    } catch (failure) {
      if (!alive.current) return
      const info = classifyLabError(failure)
      if (info.kind === 'disabled') { setOff(true); return }
      const at = Date.now()
      setNow(at)
      if (info.retryAfterSec) setRetryUntil(at + info.retryAfterSec * 1000)
      setError(info)
      setStarting(false)
    }
  }

  const retryLeftSec = Math.max(0, Math.ceil((retryUntil - now) / 1000))
  // The route takes a challenge id; a lab id names one only when the catalog has a challenge of that id (`sample` has none).
  const otherTitle = other ? labTitle?.(other) : undefined
  if (off) return <NotFound problem={problem} />
  if (!owner || !checked) return <p role="status" className="ctf-state">실습 환경을 확인하는 중…</p>
  return <section className="ctf-lab ctf-lab-launch-card" aria-labelledby={headingId} aria-busy={starting}>
    <p className="ctf-lab-launch-kicker"><FlaskConical size={16} aria-hidden="true" />{number !== undefined && `${number}번 · `}실습 환경</p>
    <h1 id={headingId}>{title}</h1>
    <p className="ctf-lab-lead">일부러 취약하게 만든 연습용 서버예요. 이 사이트의 로그인 정보는 이 서버에서 보이지 않아요.</p>
    <p className="ctf-lab-note">다른 기기나 브라우저에서 실행 중인 실습이 있으면 새로 시작할 때 그 실습은 닫혀요.</p>
    {other && <p className="ctf-lab-note">지금은 {otherTitle ? <Link to={`/study/ctf/${other}/lab`}>{otherTitle} 실습</Link> : '다른 실습'}이 실행 중이에요. 여기서 새로 시작하면 그 실습은 닫혀요.</p>}
    {unchecked && <p className="ctf-lab-note" role="status">실행 중인 실습이 있는지 확인하지 못했어요. <button type="button" className="ui-btn ui-btn--secondary" onClick={recheck} disabled={starting}>다시 확인</button></p>}
    <p role="status" className="ctf-lab-lead">{starting ? '실습 환경을 준비하는 중이에요. 보통 몇 초 걸려요.' : ''}</p>
    {error && <ErrorNote error={error} retryLeftSec={retryLeftSec} />}
    <div className="ctf-lab-actions">
      <button type="button" className="ui-btn ui-btn--primary" onClick={() => void start()} disabled={starting || retryLeftSec > 0}>
        {starting ? <LoaderCircle size={16} aria-hidden="true" className="ctf-lab-spin" /> : <Play size={16} aria-hidden="true" />}
        {starting ? '시작하는 중…' : '실습 시작'}
      </button>
      <Link className="ui-btn ui-btn--secondary" to={problem}>문제로 돌아가기</Link>
    </div>
  </section>
}

export function NotFound({ problem }: { problem: string }) {
  return <div className="ctf-state"><PageHeading>실습 환경을 찾을 수 없어요</PageHeading><p>이 문제에는 지금 열 수 있는 실습 환경이 없어요.</p><Link to={problem}>문제로 돌아가기</Link></div>
}
