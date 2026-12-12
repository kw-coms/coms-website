import { useLayoutEffect, useRef, type ComponentProps } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { ArrowUpRight, Code2, Database, Flag, Terminal } from 'lucide-react'
import StepReaderUi from './StepReaderUi'
import { chapterProblemsFor, type ChapterProblemReference } from './chapterProblems'
import { getChapterProblemDetails } from './chapterProblemDetails'
import './chapter-problems.css'

const KINDS = {
  algorithm: { label: '알고리즘', Icon: Code2 },
  ctf: { label: 'CTF', Icon: Flag },
  exercise: { label: '코드 실습', Icon: Terminal },
  sql: { label: 'SQL 실습', Icon: Database },
} as const

function ProblemCards({ courseId, problems }: { courseId: string; problems: readonly ChapterProblemReference[] }) {
  return <ul className="chapter-problems-list">
    {problems.map((problem) => {
      const detail = getChapterProblemDetails(problem, courseId)
      if (!detail) return null
      const { label, Icon } = KINDS[problem.kind]
      return <li key={`${problem.kind}:${problem.id}`}>
        <Link className="chapter-problems-card" to={detail.href}>
          <span className="chapter-problems-meta"><Icon size={15} aria-hidden="true" />{label}<span aria-hidden="true">·</span>{detail.difficulty}</span>
          <span className="chapter-problems-title">{detail.title}<ArrowUpRight size={16} aria-hidden="true" /></span>
          <span className="chapter-problems-note">{problem.note}</span>
        </Link>
      </li>
    })}
  </ul>
}

export function ChapterProblemBlock({ courseId, chapterId }: { courseId: string; chapterId: string }) {
  const problems = chapterProblemsFor(courseId, chapterId)
  const more = useRef<HTMLDivElement>(null)
  // The automatic list is drawn by imperative DOM, possibly before this block: take it into this section when it is already in the chapter's slot.
  useLayoutEffect(() => {
    const list = more.current?.closest('section[id]')?.querySelector('.step-slot-problems > .ex-inline')
    if (list) more.current?.append(list)
  })
  if (problems.length === 0) return null
  return <section className="chapter-problems" aria-label="이 장으로 풀어 볼 문제">
    <h3>이 장으로 풀어 볼 문제</h3>
    <ProblemCards courseId={courseId} problems={problems} />
    <div className="chapter-problems-more" ref={more} />
    <Link className="chapter-problems-all" to={`/study/${courseId}/practice#course-chapter-problems-heading`}>과정의 장별 문제 보기</Link>
  </section>
}

/** Keep the reader's chapter finish implementation independent of the problem cards. */
export default function ChapterProblemsReader(props: ComponentProps<typeof StepReaderUi>) {
  return <>
    {props.chapters.map((chapter) => createPortal(
      <ChapterProblemBlock courseId={props.courseId} chapterId={chapter.id} />,
      chapter.slots.actions,
      chapter.id,
    ))}
    <StepReaderUi {...props} />
  </>
}

export function CourseChapterProblems({ courseId, chapters, preview = false }: {
  courseId: string
  chapters: readonly { id: string; title: string }[]
  preview?: boolean
}) {
  const linked = chapters.filter((chapter) => chapterProblemsFor(courseId, chapter.id).length > 0)
  if (linked.length === 0) return null
  return <section className="chapter-problems-course" aria-labelledby="course-chapter-problems-heading">
    <h2 id="course-chapter-problems-heading">강의별 문제</h2>
    {linked.map((chapter) => <section className="chapter-problems-group" key={chapter.id} id={preview ? chapter.id : undefined} aria-labelledby={`chapter-problems-${chapter.id}`}>
      <h3 id={`chapter-problems-${chapter.id}`}>{preview ? chapter.title : <Link to={`/study/${courseId}#${chapter.id}`}>{chapter.title}</Link>}</h3>
      <ProblemCards courseId={courseId} problems={chapterProblemsFor(courseId, chapter.id)} />
    </section>)}
  </section>
}

