import { useState } from 'react'
import { Link } from 'react-router-dom'
import { studyOutline } from '../studyOutline'
import { courseQuestions, type ChoiceQuestion } from './bank'
import './practice.css'

interface CoursePracticeProps {
  studyId: string
  completedIds?: string[]
  onPass?: (exerciseId: string) => void
}

function rotatedChoices(question: ChoiceQuestion) {
  const offset = [...question.id].reduce((sum, character) => sum + character.charCodeAt(0), 0) % 3
  return question.choices.map((choice, index) => ({ choice, originalIndex: index })).map((_, index, options) => options[(index + offset) % options.length])
}

export function CoursePractice({ studyId, completedIds = [], onPass }: CoursePracticeProps) {
  const questions = courseQuestions[studyId] ?? []
  const chapters = studyOutline[studyId]?.filter((chapter) => questions.some((question) => question.chapter === chapter.id)) ?? []
  const [chapterId, setChapterId] = useState(chapters[0]?.id ?? '')
  const [selections, setSelections] = useState<Record<string, number>>({})
  const [checked, setChecked] = useState<Record<string, boolean>>({})
  const [passed, setPassed] = useState<string[]>([])
  const done = new Set([...completedIds, ...passed])
  const selectedChapter = chapters.some((chapter) => chapter.id === chapterId) ? chapterId : chapters[0]?.id
  const visible = questions.filter((question) => question.chapter === selectedChapter)

  const check = (question: ChoiceQuestion) => {
    if (selections[question.id] === undefined) return
    setChecked((current) => ({ ...current, [question.id]: true }))
    if (selections[question.id] === question.answer && !done.has(question.id)) {
      setPassed((current) => [...current, question.id])
      onPass?.(question.id)
    }
  }

  return <section className="study-practice" aria-label="장별 실습">
    <div className="study-practice-heading">
      <div>
        <p>상황에 맞는 답을 골라 이유를 확인하세요.</p>
      </div>
      <p role="status">{done.size} / {questions.length}문제 완료</p>
    </div>
    <label className="study-practice-select">장 선택
      <select value={selectedChapter ?? ''} onChange={(event) => setChapterId(event.target.value)}>
        {chapters.map((chapter) => <option key={chapter.id} value={chapter.id}>{chapter.title}</option>)}
      </select>
    </label>
    <div className="study-practice-questions">
      {visible.map((question, questionIndex) => {
        const selected = selections[question.id]
        const isChecked = checked[question.id]
        const isCorrect = isChecked && selected === question.answer
        return <article className="study-practice-question" key={question.id}>
          <h3>{questionIndex + 1}. {question.prompt}</h3>
          <div role="group" aria-label={`${questionIndex + 1}번 답`} className="study-practice-choices">
            {rotatedChoices(question).map(({ choice, originalIndex }) => <label key={choice}>
              <input type="radio" name={question.id} value={originalIndex} checked={selected === originalIndex}
                onChange={() => { setSelections((current) => ({ ...current, [question.id]: originalIndex })); setChecked((current) => ({ ...current, [question.id]: false })) }} />
              <span>{choice}</span>
            </label>)}
          </div>
          <button type="button" onClick={() => check(question)} disabled={selected === undefined}>답 확인</button>
          {isChecked && <p role="status" aria-live="polite" className={isCorrect ? 'study-practice-correct' : 'study-practice-incorrect'}>
            <strong>{isCorrect ? '정답이에요.' : '다시 생각해 보세요.'}</strong> {question.explanation}
          </p>}
          {done.has(question.id) && <p className="study-practice-done">완료한 문제</p>}
        </article>
      })}
    </div>
    {chapters.length > 0 && <Link to={`/study/${studyId}#${selectedChapter}`}>이 장의 자료 다시 보기 →</Link>}
  </section>
}

export default CoursePractice
