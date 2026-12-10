import { useEffect, useState } from 'react'
import { CASE_SIZES } from '../../../study/exercises/liveJudge/judgeCases'
import { verdictLabel, type Verdict } from '../../../study/exercises/liveJudge/judgeVerdict'

// The test bench of sheet A-04: a signal-flow diagram that follows the real judge. It only listens to the events the judge panel
// already emits (`fs:judge`), so each probe lights when its case really finishes and prints the time that case really took.

const EVENT = 'fs:judge'
type Probe = { state: string; ms?: number }
const idle = (): Probe[] => CASE_SIZES.map(() => ({ state: 'idle' }))
const fmt = (v: number) => (v < 0.05 ? '<0.1' : v < 10 ? v.toFixed(1) : String(Math.round(v)))

export default function Bench() {
  const [run, setRun] = useState<'idle' | 'run' | 'done'>('idle')
  const [probes, setProbes] = useState<Probe[]>(idle)
  const [verdict, setVerdict] = useState<Verdict | null>(null)
  useEffect(() => {
    const on = (event: Event) => {
      const d = (event as CustomEvent).detail
      if (d?.stage === 'start') { setRun('run'); setProbes(idle()); setVerdict(null) }
      else if (d?.stage === 'case') setProbes((prev) => prev.map((p, i) => (i === d.index ? { state: d.state, ms: d.ms } : p)))
      else if (d?.stage === 'verdict') { setRun('done'); setVerdict(d.verdict) }
    }
    window.addEventListener(EVENT, on)
    return () => window.removeEventListener(EVENT, on)
  }, [])
  const lit = probes.filter((p) => p.state === 'ok').length
  return (
    <div className="bp-bench" data-s={run} aria-hidden="true">
      <div className="bp-bench__node"><small>입력</small><b>solution.js</b></div>
      <i className="bp-bench__wire" />
      <div className="bp-bench__node"><small>격리</small><b>실행기</b></div>
      <i className="bp-bench__wire" />
      <div className="bp-bench__node"><small>러너</small><b>케이스마다 새로</b></div>
      <ol className="bp-bench__bus">
        {probes.map((p, i) => (
          <li key={i} data-c={p.state}>
            <i />
            <small>TP{String(i + 1).padStart(2, '0')}</small>
            <b>{p.state === 'ok' ? fmt(p.ms ?? 0) : p.state === 'idle' ? '—' : p.state === 'run' ? '…' : p.state.toUpperCase()}</b>
          </li>
        ))}
      </ol>
      <div className="bp-bench__node bp-bench__out" data-v={verdict?.kind}><small>판정</small><b>{verdict ? verdictLabel(verdict) : lit ? `${lit}/${CASE_SIZES.length}` : '대기'}</b></div>
    </div>
  )
}
