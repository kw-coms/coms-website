import { Link } from 'react-router-dom'
import { courseQuestions } from './bank'
import { isSqlCourse, SQL_EXERCISES_BY_COURSE } from './sqlBank'
import { ChoiceQuestionCard } from './ChoiceQuestionCard'
import { useChoiceAnswers } from './useChoiceAnswers'
import './practice.css'

/** "확인 문제" at the end of a lesson chapter: the course's choice questions for that chapter, answered right there. SQL's query exercises need their runner, so they link to the practice page. */
export default function ChapterQuestions({ courseId, chapterId, completedIds, onPass }: { courseId: string; chapterId: string; completedIds: readonly string[]; onPass: (exerciseId: string) => void }) {
  const questions = (courseQuestions[courseId] ?? []).filter((question) => question.chapter === chapterId)
  const queries = isSqlCourse(courseId) ? SQL_EXERCISES_BY_COURSE[courseId].filter((exercise) => exercise.chapter === chapterId) : []
  const answers = useChoiceAnswers(completedIds, onPass)
  if (!questions.length && !queries.length) return null
  const solved = questions.filter((question) => answers.done.has(question.id)).length
  const queriesDone = queries.filter((exercise) => completedIds.includes(exercise.id)).length
  return <section className="step-questions" aria-labelledby={`step-q-${chapterId}`}>
    <div className="step-block-head">
      <h3 id={`step-q-${chapterId}`}>확인 문제</h3>
      <span className="step-block-note">{solved + queriesDone} / {questions.length + queries.length}문제 완료</span>
    </div>
    {questions.length > 0 && <div className="study-practice-questions">
      {questions.map((question, index) => <ChoiceQuestionCard key={question.id} question={question} number={index + 1} answers={answers} />)}
    </div>}
    {queries.length > 0 && <Link className="step-query-link" to={`/study/${courseId}/practice`}>
      <strong>이 장의 SQL 실습 {queries.length}문제</strong><span>직접 쿼리를 써서 풀어요 →</span>
    </Link>}
  </section>
}
