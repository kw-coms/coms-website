import { Link } from 'react-router-dom'
import { ArrowRight, PartyPopper } from 'lucide-react'
import { findStudy } from './studies'
import { UNITS, pathOfUnit } from './units'
import { chapters as exerciseChapters } from './exercises/chapters'
import { hasCoursePractice } from './practice/coursePracticeIds'
import type { StepChapter } from './stepReader'
import { josa } from '../../utils/josa'

/** The panel under the last chapter once it is finished: what was done, where to practise, and the next course on the same path. */
export default function CourseComplete({ courseId, chapters, done, onJump }: { courseId: string; chapters: StepChapter[]; done: ReadonlySet<string>; onJump: (index: number) => void }) {
  const study = findStudy(courseId)
  const missing = chapters.map((chapter, i) => ({ chapter, i })).filter(({ chapter }) => !done.has(chapter.id))
  const path = pathOfUnit(courseId)
  const nextId = path?.courses[path.courses.indexOf(courseId) + 1]
  const next = nextId ? findStudy(nextId) : undefined
  const practice = hasCoursePractice(courseId) || courseId in exerciseChapters || courseId === 'arduino'
  return <section id="step-complete" className="step-complete" tabIndex={-1} aria-labelledby="step-complete-title">
    <PartyPopper size={28} aria-hidden="true" />
    <div>
      <h3 id="step-complete-title">{study?.title} 과정을 마쳤어요</h3>
      <p>{missing.length === 0 ? `${chapters.length}개 장을 모두 읽었어요.` : `마지막 장까지 왔어요. 아직 완료로 표시하지 않은 장이 ${missing.length}개 있어요.`}</p>
      {missing.length > 0 && <button type="button" className="step-skip" onClick={() => onJump(missing[0].i)}>{missing[0].chapter.title}{josa(missing[0].chapter.title, '으로', '로')} 가기</button>}
    </div>
    <ul className="step-complete-links">
      {practice && <li><Link to={`/study/${courseId}/practice`}><strong>실습 문제 풀기</strong><span>배운 내용을 직접 풀어 봐요</span><ArrowRight size={16} aria-hidden="true" /></Link></li>}
      {next && nextId && <li><Link to={`/study/units/${nextId}`}><strong>다음 과정 · {next.title}</strong><span>{UNITS[nextId]?.summary ?? next.subtitle}</span><ArrowRight size={16} aria-hidden="true" /></Link></li>}
      {!next && <li><Link to={`/study/units/${courseId}`}><strong>이 과정 평점 남기기</strong><span>다른 과정은 스터디 자료에서 골라요</span><ArrowRight size={16} aria-hidden="true" /></Link></li>}
    </ul>
  </section>
}
