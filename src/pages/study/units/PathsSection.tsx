import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { PATH_LIST } from '../units'
import { unitPercent } from '../unitModel'
import { RatingText, TierChip } from './parts'
import { useAllProgress, useUnitRatings, useViewer } from './useLearning'
import './unit.css'

/** Hub block: one card per Path (roadmap track) with its tier, average rating, unit count and, for members, how many units are finished. */
export default function PathsSection() {
  const { memberId } = useViewer()
  const { byCourse } = useAllProgress()
  const ratings = useUnitRatings()
  return <section className="unit-paths" aria-labelledby="unit-paths-title">
    <div className="study-hub-track-head"><h2 id="unit-paths-title">학습 Path</h2><p>순서대로 따라가면 한 분야를 끝까지 익히는 Unit 묶음이에요</p></div>
    <ul className="unit-paths-grid">{PATH_LIST.map((path) => {
      const finished = path.courses.filter((id) => unitPercent(id, byCourse?.[id]) === 100).length
      const started = path.courses.filter((id) => unitPercent(id, byCourse?.[id]) > 0).length
      return <li key={path.id} className="study-card unit-path-card">
        <span className="unit-path-card-top"><h3 className="study-card-title"><Link className="study-card-link" to={`/study/paths/${path.id}`}>{path.title} Path</Link></h3><TierChip tier={path.meta.tier} /></span>
        <ArrowRight className="study-card-go" size={16} aria-hidden="true" />
        <span className="study-card-desc">{path.meta.summary}</span>
        <span className="unit-path-card-foot">
          <RatingText value={ratings.rated(path.courses)} />
          <span>Unit {path.courses.length}개</span>
        </span>
        {memberId && byCourse && <span className="study-card-done">{finished === path.courses.length ? '모든 Unit 완료' : started ? `${finished}/${path.courses.length} Unit 완료 · 학습 중` : '아직 시작하지 않았어요'}</span>}
      </li>
    })}</ul>
  </section>
}
