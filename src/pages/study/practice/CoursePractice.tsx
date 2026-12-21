import { Link, useSearchParams } from 'react-router-dom'
import { studyOutline } from '../studyOutline'
import { courseQuestions } from './bank'
import { ChoiceQuestionCard } from './ChoiceQuestionCard'
import { useChoiceAnswers } from './useChoiceAnswers'
import './practice.css'

interface CoursePracticeProps {
  studyId: string
  completedIds?: string[]
  onPass?: (exerciseId: string) => void
}

export function CoursePractice({ studyId, completedIds = [], onPass }: CoursePracticeProps) {
  const questions = courseQuestions[studyId] ?? []
  const chapters = studyOutline[studyId]?.filter((chapter) => questions.some((question) => question.chapter === chapter.id)) ?? []
  const [searchParams, setSearchParams] = useSearchParams()
  const chapterId = searchParams.get('chapter') ?? ''
  const setChapterId = (value: string) => setSearchParams((current) => {
    const next = new URLSearchParams(current)
    next.set('chapter', value)
    return next
  }, { replace: true })
  const answers = useChoiceAnswers(completedIds, onPass)
  const done = answers.done
  const selectedChapter = chapters.some((chapter) => chapter.id === chapterId) ? chapterId : chapters[0]?.id
  const visible = questions.filter((question) => question.chapter === selectedChapter)

  return <section className="study-practice" aria-label="장별 실습">
    <div className="study-practice-heading">
      <div>
        <p>상황에 맞는 답을 골라 이유를 확인하세요.</p>
      </div>
      <p role="status">{questions.filter(({ id }) => done.has(id)).length} / {questions.length}문제 완료</p>
    </div>
    <label className="study-practice-select">장 선택
      <select value={selectedChapter ?? ''} onChange={(event) => setChapterId(event.target.value)}>
        {chapters.map((chapter) => <option key={chapter.id} value={chapter.id}>{chapter.title}</option>)}
      </select>
    </label>
    <div className="study-practice-questions">
      {visible.map((question, questionIndex) => <ChoiceQuestionCard key={question.id} question={question} number={questionIndex + 1} answers={answers} />)}
    </div>
    {chapters.length > 0 && <Link to={`/study/${studyId}#${selectedChapter}`}>이 장의 자료 다시 보기 →</Link>}
  </section>
}

export default CoursePractice
