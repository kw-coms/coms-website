import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { FlaskConical, LoaderCircle, Play } from 'lucide-react'
import PageHeading from '../../components/PageHeading'
import { probeCtfLab, startCtfLab, stopCtfLab } from '../../services/ctfLabApi'
import { ErrorNote, type CtfLabApi } from './CtfLabPanel'
import { classifyLabError, labPath, loadRun, saveRun, type LabError } from './ctfLabs'

const realApi: CtfLabApi = { start: startCtfLab, stop: stopCtfLab, probe: probeCtfLab }
const goTo = (path: string) => window.location.replace(path)

type LaunchViewProps = { owner: string; labId: string; number?: number; title: string; problem: string; api?: CtfLabApi; go?: (path: string) => void }

/** The start card, for one member and one lab: remount it (key `${owner}:${labId}`) when either changes, so nothing carries over. */
export function CtfLabLaunchView({ owner, labId, number, title, problem, api = realApi, go = goTo }: LaunchViewProps) {
  const headingId = useId()
  // Read once: a remembered run is asked about first, and only a blank owner skips storage (loadRun returns null for it).
  const [run] = useState(() => loadRun(owner, labId))
  const [checked, setChecked] = useState(false)
  const [starting, setStarting] = useState(false)
  const [off, setOff] = useState(false)
  const [error, setError] = useState<LabError | null>(null)
  const [retryUntil, setRetryUntil] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  useEffect(() => {
    if (!owner || !run) return
    const path = labPath(run.id)
    if (!path) return
    let current = true
    api.probe(run.id).then(
      () => { if (current) go(path) },
      (failure: { status?: number } | null) => {
        if (!current) return
        // 401/404: the instance has ended. Anything else says nothing about the lab, so the record stays and the member can still start one.
        if (failure?.status === 401 || failure?.status === 404) saveRun(owner, labId, null)
        else setError(classifyLabError({ isNetworkError: true }))
        setChecked(true)
      })
    return () => { current = false }
  }, [api, go, owner, labId, run])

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
  if (off) return <NotFound problem={problem} />
  if (!owner || (run && !checked)) return <p role="status" className="ctf-state">실습 환경을 확인하는 중…</p>
  return <section className="ctf-lab ctf-lab-launch-card" aria-labelledby={headingId} aria-busy={starting}>
    <p className="ctf-lab-launch-kicker"><FlaskConical size={16} aria-hidden="true" />{number !== undefined && `${number}번 · `}실습 환경</p>
    <h1 id={headingId}>{title}</h1>
    <p className="ctf-lab-lead">일부러 취약하게 만든 연습용 서버예요. 이 사이트의 로그인 정보는 이 서버에서 보이지 않아요.</p>
    <p className="ctf-lab-note">다른 기기나 브라우저에서 실행 중인 실습이 있으면 새로 시작할 때 그 실습은 닫혀요.</p>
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
