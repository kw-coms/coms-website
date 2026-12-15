import type { ChoiceQuestion } from './bank'
import type { useChoiceAnswers } from './useChoiceAnswers'

function rotatedChoices(question: ChoiceQuestion) {
  const offset = [...question.id].reduce((sum, character) => sum + character.charCodeAt(0), 0) % question.choices.length
  return question.choices.map((choice, index) => ({ choice, originalIndex: index })).map((_, index, options) => options[(index + offset) % options.length])
}

/** One multiple-choice question with its "답 확인" button and explanation; shared by the practice page and the lesson's chapter finish. */
export function ChoiceQuestionCard({ question, number, answers }: { question: ChoiceQuestion; number: number; answers: ReturnType<typeof useChoiceAnswers> }) {
  const selected = answers.selections[question.id]
  const isChecked = answers.checked[question.id]
  const isCorrect = isChecked && selected === question.answer
  return <article className="study-practice-question">
    <h3>{number}. {question.prompt}</h3>
    <div role="group" aria-label={`${number}번 답`} className="study-practice-choices">
      {rotatedChoices(question).map(({ choice, originalIndex }) => <label key={choice}>
        <input type="radio" name={question.id} value={originalIndex} checked={selected === originalIndex} onChange={() => answers.select(question, originalIndex)} />
        <span>{choice}</span>
      </label>)}
    </div>
    <button type="button" onClick={() => answers.check(question)} disabled={selected === undefined}>답 확인</button>
    {isChecked && <p role="status" aria-live="polite" className={isCorrect ? 'study-practice-correct' : 'study-practice-incorrect'}>
      <strong>{isCorrect ? '정답이에요.' : '다시 생각해 보세요.'}</strong> {question.explanation}
    </p>}
    {answers.done.has(question.id) && <p className="study-practice-done">완료한 문제</p>}
  </article>
}
