import { MEMORY_LIMIT_MB, TIME_LIMIT_MS, type Exercise } from './types'

const seconds = (ms: number) => `${ms / 1000}초`

/** BOJ-style strip under the title: the judge limits, and the solver counts when the runner has them. */
export default function ProblemLimits({ problem, stats }: { problem: Pick<Exercise, 'timeLimitMs' | 'memoryLimitMb'>; stats?: { solved: number; accepted: number; wrong: number } }) {
  const tried = stats ? stats.accepted + stats.wrong : 0
  const items: [string, string][] = [
    ['시간 제한', seconds(problem.timeLimitMs ?? TIME_LIMIT_MS.default)],
    ['메모리 제한', `${problem.memoryLimitMb ?? MEMORY_LIMIT_MB.default} MB`],
    ...(stats ? [['맞힌 사람', `${stats.solved}명`] as [string, string]] : []),
    ...(tried > 0 && stats ? [['정답 비율', `${Math.floor(stats.accepted / tried * 1000) / 10}%`] as [string, string]] : []),
  ]
  // Rounded down, so a problem someone got wrong never reads 100%.
  return <div className="pj-limits" role="group" aria-label="채점 제한">
    <dl>{items.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    <p>Java는 2배(시작 시간 0.5초 더), Python·JavaScript는 3배 시간을 줘요.</p>
  </div>
}
