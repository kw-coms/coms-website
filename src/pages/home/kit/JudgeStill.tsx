import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { CASE_SIZES, LIVE_PROBLEM_NUMBER, STARTER } from '../../study/exercises/liveJudge/judgeCases'
import { numberedProblemPath } from '../../study/exercises/problemNumbers'

// The judge as plain markup: shown while the real one loads, and instead of it under reduced motion, lite or data saver on
// phones. Same class hooks as JudgePanel (`<prefix>-judge...`) so one stylesheet dresses both and nothing shifts when it swaps in.

export default function JudgeStill({ compact, prefix: p = 'fs' }: { compact: boolean; prefix?: string }) {
  // On a phone the panel is one short example with a way into the real problem, not a long read-only listing.
  const lines = STARTER.trimEnd().split('\n').slice(0, compact ? 7 : undefined)
  return (
    <div className={`${p}-judge judge-still`} data-state="still" data-compact={compact || undefined}>
      <div className={`${p}-judge__bar`}>
        <code>solution.js</code>
        <Link className={`${p}-judge__prob`} to={numberedProblemPath(LIVE_PROBLEM_NUMBER)}><code>{LIVE_PROBLEM_NUMBER}</code><span>가장 긴 증가하는 부분 수열</span></Link>
      </div>
      <div className={`${p}-judge__body`}>
        <pre className={`${p}-judge__code judge-still__code`} aria-label="풀이 코드 예시"><code>{lines.map((line, i) => <span key={i} className={`${p}-line`} data-n={i + 1}>{line}{'\n'}</span>)}</code></pre>
        {compact ? (
          <div className={`${p}-judge__open`}>
            <p>제출하면 테스트 케이스 {CASE_SIZES.length}개를 이 브라우저 안에서 채점합니다.</p>
            <Link className="apple-action-primary" to={numberedProblemPath(LIVE_PROBLEM_NUMBER)}>문제 열기<ArrowRight size={16} aria-hidden="true" /></Link>
          </div>
        ) : (
          <div className={`${p}-judge__panel`}>
            <p className={`${p}-judge__head`}>테스트 케이스 {CASE_SIZES.length}개</p>
            <ol className={`${p}-cases`}>
              {CASE_SIZES.map((n, i) => <li key={i} className={`${p}-case`} data-c="idle"><b>{i + 1}</b><span>N={n.toLocaleString('ko-KR')}</span><em className={`${p}-bar`}><i /></em><code>대기</code></li>)}
            </ol>
            <p className={`${p}-judge__verdict`}>제출하면 이 브라우저 안에서 채점합니다.</p>
          </div>
        )}
      </div>
    </div>
  )
}

