import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useLocation, useParams } from 'react-router-dom'
import { FlaskConical, LoaderCircle, Play } from 'lucide-react'
import PageHeading from '../../components/PageHeading'
import { useAuth } from '../../contexts/useAuth'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { getCtfChallenge, listCtfChallenges } from '../../services/ctfApi'
import { probeCtfLab, startCtfLab, stopCtfLab } from '../../services/ctfLabApi'
import { ErrorNote, type CtfLabApi } from './CtfLabPanel'
import { classifyLabError, labPath, loadRun, saveRun, validLabId, type LabError } from './ctfLabs'
import { ctfPath } from './ctfFilter'
import '../study/study.css'
import './ctf.css'

const realApi: CtfLabApi = { start: startCtfLab, stop: stopCtfLab, probe: probeCtfLab }
const goTo = (path: string) => window.location.replace(path)

/** `/study/ctf/<number>/lab`: the stable address of a challenge's lab. Opens the member's running lab, or offers to start it. */
export default function CtfLabLaunchPage({ api = realApi, go = goTo }: { api?: CtfLabApi; go?: (path: string) => void }) {
  const { ref = '' } = useParams()
  const search = useLocation().search
  const { user } = useAuth()
  const owner = String(user?.studentId ?? '')
  const catalog = useQuery({ queryKey: ['ctf', 'challenges'], queryFn: listCtfChallenges })
  const summary = (/^\d+$/.test(ref) ? catalog.data?.find((item) => item.number === Number(ref)) : undefined) ?? catalog.data?.find((item) => item.id === ref)
  const detail = useQuery({ queryKey: ['ctf', 'challenge', owner, summary?.id], queryFn: () => getCtfChallenge(summary!.id), enabled: Boolean(summary), retry: false })
  const labId = validLabId(detail.data?.labId) ? detail.data.labId : undefined
  useDocumentTitle(summary ? `${summary.title} 실습` : undefined)

  // A remembered run is asked about first; 'checked' is set once that answer is in and the member may start one.
  const remembered = labId ? loadRun(owner, labId) : null
  const [checked, setChecked] = useState(false)
  const [phase, setPhase] = useState<'ready' | 'starting' | 'off'>('ready')
  const [error, setError] = useState<LabError | null>(null)

  useEffect(() => {
    if (!labId || !remembered) return
    const run = remembered
    let alive = true
    api.probe(run.id).then(
      () => { if (alive) go(labPath(run.id) ?? '/') },
      (failure: { status?: number } | null) => {
        if (!alive) return
        // 401/404: the instance has ended. Anything else says nothing about the lab, so the member can still start one.
        if (failure?.status === 401 || failure?.status === 404) saveRun(owner, labId, null)
        else setError(classifyLabError({ isNetworkError: true }))
        setChecked(true)
      })
    return () => { alive = false }
  // `remembered` is a fresh object each render; its id is what matters.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, go, owner, labId, remembered?.id])

  const problem = summary ? ctfPath(summary, search) : `/study/ctf${search}`
  const start = async () => {
    if (!labId) return
    setError(null)
    setPhase('starting')
    try {
      const instance = await api.start(labId)
      const path = labPath(instance.id)
      if (path === null || !Number.isFinite(instance.expiresAt)) throw new Error('bad lab answer')
      saveRun(owner, labId, { id: instance.id, expiresAt: instance.expiresAt, activityAt: Date.now() })
      go(path)
    } catch (failure) {
      const info = classifyLabError(failure)
      if (info.kind === 'disabled') { setPhase('off'); return }
      setError(info)
      setPhase('ready')
    }
  }

  const missing = (catalog.isSuccess && !summary) || detail.isError || (detail.isSuccess && !labId) || phase === 'off'
  return <main className="study-page ctf-problem ctf-lab-launch">
    <div className="ctf-state-wrap">
      {missing ? <div className="ctf-state"><PageHeading>실습 환경을 찾을 수 없어요</PageHeading><p>이 문제에는 지금 열 수 있는 실습 환경이 없어요.</p><Link to={problem}>문제로 돌아가기</Link></div>
        : catalog.isError ? <p role="alert" className="ctf-state">문제를 불러오지 못했습니다. <button type="button" onClick={() => void catalog.refetch()}>다시 시도</button></p>
          : !summary || !detail.isSuccess || (remembered && !checked) ? <p role="status" className="ctf-state">실습 환경을 확인하는 중…</p>
            : <section className="ctf-lab ctf-lab-launch-card" aria-labelledby="ctf-lab-launch-h">
              <p className="ctf-lab-launch-kicker"><FlaskConical size={16} aria-hidden="true" />{summary.number}번 · 실습 환경</p>
              <h1 id="ctf-lab-launch-h">{summary.title}</h1>
              <p className="ctf-lab-lead">일부러 취약하게 만든 연습용 서버예요. 이 사이트의 로그인 정보는 이 서버에서 보이지 않아요.</p>
              {error && <ErrorNote error={error} retryLeftSec={error.retryAfterSec ?? 0} />}
              <div className="ctf-lab-actions">
                <button type="button" className="ui-btn ui-btn--primary" onClick={() => void start()} disabled={phase === 'starting'}>
                  {phase === 'starting' ? <LoaderCircle size={16} aria-hidden="true" className="ctf-lab-spin" /> : <Play size={16} aria-hidden="true" />}
                  {phase === 'starting' ? '시작하는 중…' : '실습 시작'}
                </button>
                <Link className="ui-btn ui-btn--secondary" to={problem}>문제로 돌아가기</Link>
              </div>
            </section>}
    </div>
  </main>
}
