import { Link } from 'react-router-dom'

export type StepTarget = { to: string; title: string }

/** Previous and next problem in the list's own order; the algorithm judge and the CTF room share it. */
export default function ProblemStepNav({ prev, next }: { prev?: StepTarget; next?: StepTarget }) {
  return <nav className="pj-step" aria-label="이전·다음 문제">
    {prev ? <Link to={prev.to} rel="prev"><small>← 이전 문제</small><span>{prev.title}</span></Link> : <span className="pj-step-off" aria-hidden="true" />}
    {next ? <Link to={next.to} rel="next"><small>다음 문제 →</small><span>{next.title}</span></Link> : <span className="pj-step-off" aria-hidden="true" />}
  </nav>
}
