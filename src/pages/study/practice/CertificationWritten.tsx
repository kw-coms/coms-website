import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ChoiceQuestion } from './bank'
import type { CertificationTrack } from './certificationTypes'
import {
  MOCK_MINUTES, MOCK_QUESTIONS, pickMockExam, topicStats, wrongQuestions, writtenTotals,
  type CertProgress,
} from './certificationProgress'

type RecordFn = (results: readonly { id: string; ok: boolean }[]) => void
export type WrittenScope = 'all' | 'wrong' | `topic:${string}`
type Session = { kind: 'practice'; scope: WrittenScope; ids: string[]; run: number; focus: boolean } | { kind: 'mock'; ids: string[]; run: number; focus: boolean }

function choicesFor(question: ChoiceQuestion) {
  const offset = [...question.id].reduce((sum, character) => sum + character.charCodeAt(0), 0) % question.choices.length
  return question.choices.map((choice, index) => ({ choice, index })).map((_, index, all) => all[(index + offset) % all.length])
}

// reveal: 채점한 뒤 정답 번호. 정답 보기와 틀리게 고른 보기를 표시한다.
function Choices({ question, selected, disabled, onSelect, label, reveal }: { question: ChoiceQuestion; selected: number | null; disabled?: boolean; onSelect: (index: number) => void; label: string; reveal?: number }) {
  const result = (index: number) => reveal === undefined ? undefined : index === reveal ? 'correct' : index === selected ? 'wrong' : undefined
  return <div role="group" aria-label={label} className="study-practice-choices">
    {choicesFor(question).map(({ choice, index }) => <label key={choice} data-result={result(index)}>
      <input type="radio" name={question.id} checked={selected === index} value={index} disabled={disabled} onChange={() => onSelect(index)} />
      <span>{choice}</span>
      {result(index) && <b className="study-practice-mark">{result(index) === 'correct' ? '정답' : '내가 고른 답'}</b>}
    </label>)}
  </div>
}

function Finish({ questions, answers, heading, onAgain, againLabel, onWrong }: {
  questions: ChoiceQuestion[]; answers: (number | undefined)[]; heading: string; onAgain: () => void; againLabel: string; onWrong?: () => void
}) {
  const score = answers.filter((answer, i) => answer === questions[i].answer).length
  const title = heading.replace('{score}', String(score))
  const headingRef = useRef<HTMLHeadingElement>(null)
  // The button that opened the result is gone by now; put focus on the result instead of dropping it to the page.
  useEffect(() => { headingRef.current?.focus() }, [])
  return <div className="study-practice-finish">
    <p role="status" className="cert-sr">{title}</p>
    <h2 ref={headingRef} tabIndex={-1}>{title}</h2>
    <ol>{questions.map((item, i) => <li key={item.id}>
      <strong>{item.chapter} · {answers[i] === undefined ? '풀지 않음' : answers[i] === item.answer ? '정답' : '오답'}</strong>
      <p>{item.explanation}</p>
    </li>)}</ol>
    <div className="cert-finish-actions">
      <button type="button" onClick={onAgain}>{againLabel}</button>
      {onWrong && score < questions.length && <button type="button" className="cert-secondary" onClick={onWrong}>틀린 문제만 오답 노트로 풀기</button>}
    </div>
  </div>
}

function PracticeRun({ questions, record, onAgain, onWrong, focusStart }: { questions: ChoiceQuestion[]; record: RecordFn; onAgain: () => void; onWrong: () => void; focusStart: boolean }) {
  const [index, setIndex] = useState(0)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const nextRef = useRef<HTMLButtonElement>(null)
  const skip = useRef(!focusStart)
  const [selected, setSelected] = useState<number | null>(null)
  const [answers, setAnswers] = useState<number[]>([])
  const finished = index === questions.length
  const question = questions[index]
  const checked = answers.length > index
  // Each press below replaces the button that was pressed, so focus follows the content: the new question's
  // heading after 다음 문제 (or when this run was started from another button), the next-step button after 답 확인.
  useEffect(() => {
    if (skip.current) { skip.current = false; return }
    headingRef.current?.focus()
  }, [index])
  useEffect(() => { if (checked) nextRef.current?.focus() }, [checked])
  if (finished) return <Finish questions={questions} answers={answers} heading={`{score} / ${questions.length}개 정답`} onAgain={onAgain} againLabel="다시 풀기" onWrong={onWrong} />
  const correct = answers[index] === question.answer
  return <article className="study-practice-question">
    <p className="study-practice-step" role="status">{index + 1} / {questions.length} · {question.chapter}</p>
    <h2 ref={headingRef} tabIndex={-1}>{question.prompt}</h2>
    <Choices question={question} selected={selected} disabled={checked} onSelect={setSelected} label={`${index + 1}번 답`} reveal={checked ? question.answer : undefined} />
    {checked ? <>
      <p role="status" aria-live="polite" className={correct ? 'study-practice-correct' : 'study-practice-incorrect'}>
        <strong>{correct ? '정답이에요.' : '오답이에요.'}</strong> {question.explanation}
      </p>
      {!correct && <p className="cert-note-hint">오답 노트에 담았어요.</p>}
      <button type="button" ref={nextRef} onClick={() => { setIndex(index + 1); setSelected(null) }}>{index + 1 === questions.length ? '결과 보기' : '다음 문제'}</button>
    </> : <button type="button" disabled={selected === null} onClick={() => {
      setAnswers((current) => [...current, selected!])
      record([{ id: question.id, ok: selected === question.answer }])
    }}>답 확인</button>}
  </article>
}

const clock = (seconds: number) => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`

function MockRun({ questions, record, onAgain, focusStart }: { questions: ChoiceQuestion[]; record: RecordFn; onAgain: () => void; focusStart: boolean }) {
  const headingRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => { if (focusStart) headingRef.current?.focus() }, [focusStart])
  const [index, setIndex] = useState(0)
  const [picked, setPicked] = useState<Partial<Record<string, number>>>({})
  const [submitted, setSubmitted] = useState(false)
  const [left, setLeft] = useState(MOCK_MINUTES * 60)
  const [end] = useState(() => Date.now() + MOCK_MINUTES * 60_000)
  const [notice, setNotice] = useState('')
  const warned = useRef(0)
  // The interval and the 제출 button both finish through here with the latest picks.
  const pickedRef = useRef(picked)
  const finish = useCallback(() => {
    setSubmitted(true)
    const given = pickedRef.current
    record(questions.filter((question) => given[question.id] !== undefined).map((question) => ({ id: question.id, ok: given[question.id] === question.answer })))
  }, [questions, record])
  useEffect(() => {
    if (submitted) return undefined
    const timer = window.setInterval(() => {
      const remaining = Math.max(0, Math.round((end - Date.now()) / 1000))
      setLeft(remaining)
      // Crossing, not equality, so a throttled background tab still gets each notice once.
      if (remaining <= 60 && warned.current < 2) { warned.current = 2; setNotice('남은 시간 1분') }
      else if (remaining <= 300 && warned.current < 1) { warned.current = 1; setNotice('남은 시간 5분') }
      if (remaining === 0) finish()
    }, 1000)
    return () => window.clearInterval(timer)
  }, [submitted, end, finish])
  if (submitted) {
    const timeUp = left === 0
    return <Finish questions={questions} answers={questions.map((question) => picked[question.id])} heading={`모의고사 {score} / ${questions.length}개 정답${timeUp ? ' (시간 종료)' : ''}`} onAgain={onAgain} againLabel="새 모의고사" />
  }
  const question = questions[index]
  const answered = Object.keys(picked).length
  return <article className="study-practice-question cert-mock">
    <div className="cert-mock-bar">
      <p className="study-practice-step">모의고사 {index + 1} / {questions.length} · {question.chapter}</p>
      <p className="cert-timer" role="timer" aria-live="off" aria-label={`남은 시간 ${clock(left)}`}>{clock(left)}</p>
    </div>
    {notice && <p role="status" className="cert-time-note">{notice}</p>}
    <h2 ref={headingRef} tabIndex={-1}>{question.prompt}</h2>
    <Choices question={question} selected={picked[question.id] ?? null} onSelect={(choice) => { pickedRef.current = { ...pickedRef.current, [question.id]: choice }; setPicked(pickedRef.current) }} label={`${index + 1}번 답`} />
    <div className="cert-mock-nav">
      <button type="button" className="cert-secondary" disabled={index === 0} onClick={() => setIndex(index - 1)}>이전</button>
      {index + 1 < questions.length
        ? <button type="button" onClick={() => setIndex(index + 1)}>다음</button>
        : <button type="button" onClick={finish}>제출하기</button>}
      <span className="cert-mock-count">{answered}/{questions.length} 응답 · 해설은 제출 후에 볼 수 있어요</span>
    </div>
    {index + 1 < questions.length && <button type="button" className="cert-link-button" onClick={finish}>지금 제출하기</button>}
  </article>
}

function Scoreboard({ track, progress, onTopic }: { track: CertificationTrack; progress: CertProgress; onTopic: (title: string) => void }) {
  const stats = topicStats(track, progress)
  const totals = writtenTotals(track.questions, progress)
  return <details className="cert-score">
    <summary>주제별 점수 <span>정답 {totals.correct} · 오답 {totals.wrong} · 전체 {track.questions.length}</span></summary>
    <table className="cert-table cert-score-table">
      <caption className="cert-sr">주제별 정답 수</caption>
      <thead><tr><th scope="col">주제</th><th scope="col">정답 / 전체</th><th scope="col"><span className="cert-sr">풀기</span></th></tr></thead>
      <tbody>{stats.map((row) => <tr key={row.id}>
        <th scope="row">{row.title}</th>
        <td><progress max={row.total} value={row.correct} aria-label={`${row.title} 정답`} /> <span>{row.correct} / {row.total}{row.wrong > 0 && <em> · 오답 {row.wrong}</em>}</span></td>
        <td><button type="button" className="cert-link-button" onClick={() => onTopic(row.title)} aria-label={`${row.title} 문제 풀기`}>풀기</button></td>
      </tr>)}</tbody>
    </table>
  </details>
}

export function WrittenPractice({ track, hidden, progress, record, initialScope = 'all', focusStart = false }: {
  track: CertificationTrack; hidden: boolean; progress: CertProgress; record: RecordFn; initialScope?: WrittenScope; focusStart?: boolean
}) {
  const byId = useMemo(() => new Map(track.questions.map((question) => [question.id, question])), [track])
  const idsFor = (scope: WrittenScope) => (scope === 'all' ? track.questions
    : scope === 'wrong' ? wrongQuestions(track.questions, progress)
      : track.questions.filter((question) => question.chapter === scope.slice(6))).map((question) => question.id)
  const [session, setSession] = useState<Session>(() => ({ kind: 'practice', scope: initialScope, ids: idsFor(initialScope), run: 0, focus: focusStart }))
  // `focus`: the button that started this run is about to disappear, so the first question takes focus. A run started
  // from the 범위 select or the 모의고사 button leaves focus where it is.
  const startPractice = (scope: WrittenScope, focus = false) => setSession((current) => ({ kind: 'practice', scope, ids: idsFor(scope), run: current.run + 1, focus }))
  const startMock = (focus = false) => setSession((current) => ({ kind: 'mock', ids: pickMockExam(track.questions, MOCK_QUESTIONS).map((question) => question.id), run: current.run + 1, focus }))
  const questions = useMemo(() => session.ids.map((id) => byId.get(id)).filter((question): question is ChoiceQuestion => Boolean(question)), [session.ids, byId])
  const scope: WrittenScope = session.kind === 'practice' ? session.scope : 'all'
  const wrongCount = wrongQuestions(track.questions, progress).length

  return <section className="cert-panel cert-written" aria-label="필기 연습" hidden={hidden}>
    <div className="cert-toolbar">
      <label>범위
        <select value={scope} onChange={(event) => startPractice(event.target.value as WrittenScope)}>
          <option value="all">전체 {track.questions.length}문항</option>
          <option value="wrong">오답 노트 ({wrongCount})</option>
          <optgroup label="주제별">{track.sections.map((section) => <option key={section.id} value={`topic:${section.title}`}>{section.title}</option>)}</optgroup>
        </select>
      </label>
      <button type="button" className={session.kind === 'mock' ? 'cert-secondary is-on' : 'cert-secondary'} onClick={() => startMock()}>모의고사 {MOCK_QUESTIONS}문항 · {MOCK_MINUTES}분</button>
    </div>
    <Scoreboard track={track} progress={progress} onTopic={(title) => startPractice(`topic:${title}`, true)} />
    {session.kind === 'mock'
      ? <MockRun key={session.run} questions={questions} record={record} focusStart={session.focus} onAgain={() => startMock(true)} />
      : questions.length === 0
        ? <p className="cert-empty" role="status">{scope === 'wrong' ? '오답 노트가 비었어요. 틀린 문제가 생기면 여기에 모여요.' : '이 범위에 문제가 없어요.'}</p>
        : <PracticeRun key={`${session.run}:${scope}`} questions={questions} record={record}
          focusStart={session.focus} onAgain={() => startPractice(scope, true)} onWrong={() => startPractice('wrong', true)} />}
  </section>
}
