import { useState } from 'react'
import { certificationQuestions, type ChoiceQuestion } from './bank'
import './practice.css'

function choicesFor(question: ChoiceQuestion) {
  const offset = [...question.id].reduce((sum, character) => sum + character.charCodeAt(0), 0) % 3
  return question.choices.map((choice, index) => ({ choice, index })).map((_, index, all) => all[(index + offset) % all.length])
}

export function CertificationPractice() {
  const [track, setTrack] = useState('sqld')
  const [index, setIndex] = useState(0)
  const [selected, setSelected] = useState<number | null>(null)
  const [answers, setAnswers] = useState<number[]>([])
  const session = certificationQuestions[track]
  const question = session.questions[index]
  const checked = answers.length > index
  const finished = index === session.questions.length
  const score = answers.filter((answer, i) => answer === session.questions[i].answer).length

  const reset = (nextTrack = track) => {
    setTrack(nextTrack)
    setIndex(0)
    setSelected(null)
    setAnswers([])
  }

  return <div className="study-practice-page"><div className="study-practice">
    <div className="study-practice-heading"><div>
      <p>COM's가 만든 기초 문제입니다. 답을 확인하고 틀린 개념을 다시 살펴보세요.</p>
    </div></div>
    <label className="study-practice-select">연습 주제
      <select value={track} onChange={(event) => reset(event.target.value)}>
        {Object.entries(certificationQuestions).map(([id, value]) => <option value={id} key={id}>{value.title}</option>)}
      </select>
    </label>
    {finished ? <div className="study-practice-finish" role="status">
      <h2>{score} / {session.questions.length}개 정답</h2>
      <p>틀린 문제의 설명을 확인하고 다시 풀어 보세요.</p>
      <ol>{session.questions.map((item, questionIndex) => <li key={item.id}>
        <strong>{item.chapter} · {answers[questionIndex] === item.answer ? '정답' : '오답'}</strong>
        <p>{item.explanation}</p>
      </li>)}</ol>
      <button type="button" onClick={() => reset()}>다시 풀기</button>
    </div> : <article className="study-practice-question">
      <p className="study-practice-step" role="status">{index + 1} / {session.questions.length} · {question.chapter}</p>
      <h2>{question.prompt}</h2>
      <div role="group" aria-label={`${index + 1}번 답`} className="study-practice-choices">
        {choicesFor(question).map(({ choice, index: choiceIndex }) => <label key={choice}>
          <input type="radio" name={question.id} checked={selected === choiceIndex} value={choiceIndex} disabled={checked} onChange={() => setSelected(choiceIndex)} />
          <span>{choice}</span>
        </label>)}
      </div>
      {checked ? <>
        <p role="status" aria-live="polite" className={answers[index] === question.answer ? 'study-practice-correct' : 'study-practice-incorrect'}>
          <strong>{answers[index] === question.answer ? '정답이에요.' : '오답이에요.'}</strong> {question.explanation}
        </p>
        <button type="button" onClick={() => { setIndex(index + 1); setSelected(null) }}>{index + 1 === session.questions.length ? '결과 보기' : '다음 문제'}</button>
      </> : <button type="button" disabled={selected === null} onClick={() => setAnswers((current) => [...current, selected!])}>답 확인</button>}
    </article>}
  </div></div>
}

export default CertificationPractice
