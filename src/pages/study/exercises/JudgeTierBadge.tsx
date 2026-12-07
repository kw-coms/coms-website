import { judgeTier, votedProblem, type JudgeTierProblem } from './judgeTiers'
import './judge-catalog.css'

export function JudgeTierBadge({ problem, stats }: { problem: JudgeTierProblem; stats?: { votes?: number; votedTier?: number } }) {
  const tier = judgeTier(votedProblem(problem, stats))
  const voted = Boolean(stats?.votedTier)
  const qualifier = voted ? `동아리 투표 ${stats?.votes}명 중간값` : tier.estimated ? 'COM’s 예상 난도' : 'COM’s 난도'
  return <span className="judge-tier" data-family={tier.family} title={`${qualifier} ${tier.label}`} aria-label={`${qualifier} ${tier.label}`}>
    {tier.label}{voted ? <small>투표</small> : tier.estimated && <small>예상</small>}
  </span>
}
