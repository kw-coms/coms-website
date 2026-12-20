import { useQuery } from '@tanstack/react-query'
import { useLocation, useParams } from 'react-router-dom'
import { useAuth } from '../../contexts/useAuth'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { getCtfChallenge, listCtfChallenges } from '../../services/ctfApi'
import { currentCtfLab, probeCtfLab, startCtfLab, stopCtfLab } from '../../services/ctfLabApi'
import { ErrorNote, type CtfLabApi } from './CtfLabPanel'
import { CtfLabLaunchView, NotFound } from './CtfLabLaunchView'
import { classifyLabError, validLabId } from './ctfLabs'
import { ctfPath } from './ctfFilter'
import '../study/study.css'
import './ctf.css'

const realApi: CtfLabApi = { start: startCtfLab, stop: stopCtfLab, probe: probeCtfLab, current: currentCtfLab }
const goTo = (path: string) => window.location.replace(path)

/** `/study/ctf/<number>/lab`: the stable address of a challenge's lab. Opens the member's running lab, or offers to start it. */
export default function CtfLabLaunchPage({ api = realApi, go = goTo }: { api?: CtfLabApi; go?: (path: string) => void }) {
  const { ref = '' } = useParams()
  const search = useLocation().search
  const { user } = useAuth()
  const owner = user?.studentId ? String(user.studentId) : ''
  const catalog = useQuery({ queryKey: ['ctf', 'challenges'], queryFn: listCtfChallenges })
  const summary = (/^\d+$/.test(ref) ? catalog.data?.find((item) => item.number === Number(ref)) : undefined) ?? catalog.data?.find((item) => item.id === ref)
  const detail = useQuery({ queryKey: ['ctf', 'challenge', owner, summary?.id], queryFn: () => getCtfChallenge(summary!.id), enabled: Boolean(summary) && owner !== '', retry: false })
  const labId = validLabId(detail.data?.labId) ? detail.data.labId : undefined
  useDocumentTitle(summary ? `${summary.title} 실습` : undefined)

  const problem = summary ? ctfPath(summary, search) : `/study/ctf${search}`
  const status = (detail.error as { status?: number } | null)?.status
  const body = catalog.isError ? <p role="alert" className="ctf-state">문제를 불러오지 못했습니다. <button type="button" onClick={() => void catalog.refetch()}>다시 시도</button></p>
    : (catalog.isSuccess && !summary) || status === 404 || (detail.isSuccess && !labId) ? <NotFound problem={problem} />
      : detail.isError && (status === 401 || status === 403) ? <ErrorNote error={classifyLabError({ status })} retryLeftSec={0} />
        : detail.isError ? <p role="alert" className="ctf-state">실습 환경 정보를 불러오지 못했습니다. <button type="button" onClick={() => void detail.refetch()}>다시 시도</button></p>
          : summary && labId && owner ? <CtfLabLaunchView key={`${owner}:${labId}`} owner={owner} labId={labId} number={summary.number} title={summary.title} problem={problem} api={api} go={go} labTitle={(id) => catalog.data?.find((item) => item.id === id)?.title} />
            : <p role="status" className="ctf-state">실습 환경을 확인하는 중…</p>
  return <main className="study-page ctf-problem ctf-lab-launch"><div className="ctf-state-wrap">{body}</div></main>
}
