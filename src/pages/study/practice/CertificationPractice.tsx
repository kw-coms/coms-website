import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import type { ChoiceQuestion } from './bank'
import type { CertificationTrack } from './certificationTypes'
import { certificationCards } from './certificationDirectory'
import { certificationLoaders } from './certificationLoaders'
import { matchesPracticalAnswer } from './certificationAnswers'
import './certification.css'
import './practice.css'

function choicesFor(question: ChoiceQuestion) {
  const offset = [...question.id].reduce((sum, character) => sum + character.charCodeAt(0), 0) % 3
  return question.choices.map((choice, index) => ({ choice, index })).map((_, index, all) => all[(index + offset) % all.length])
}

function WrittenPractice({ track, hidden }: { track: CertificationTrack; hidden: boolean }) {
  const [index, setIndex] = useState(0)
  const [selected, setSelected] = useState<number | null>(null)
  const [answers, setAnswers] = useState<number[]>([])
  const finished = index === track.questions.length
  const question = track.questions[index]
  const checked = answers.length > index
  const score = answers.filter((answer, i) => answer === track.questions[i].answer).length
  const reset = () => { setIndex(0); setSelected(null); setAnswers([]) }

  return <section className="cert-panel" aria-label="필기 연습" hidden={hidden}>
    <p>COM’s 원본 필기 연습 {track.questions.length}문제입니다. 답을 확인하고 해설을 읽어 보세요.</p>
    {finished ? <div className="study-practice-finish" role="status">
      <h2>{score} / {track.questions.length}개 정답</h2>
      <ol>{track.questions.map((item, questionIndex) => <li key={item.id}>
        <strong>{item.chapter} · {answers[questionIndex] === item.answer ? '정답' : '오답'}</strong>
        <p>{item.explanation}</p>
      </li>)}</ol>
      <button type="button" onClick={reset}>다시 풀기</button>
    </div> : <article className="study-practice-question">
      <p className="study-practice-step" role="status">{index + 1} / {track.questions.length} · {question.chapter}</p>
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
        <button type="button" onClick={() => { setIndex(index + 1); setSelected(null) }}>{index + 1 === track.questions.length ? '결과 보기' : '다음 문제'}</button>
      </> : <button type="button" disabled={selected === null} onClick={() => setAnswers((current) => [...current, selected!])}>답 확인</button>}
    </article>}
  </section>
}

function PracticalPractice({ track, hidden }: { track: CertificationTrack; hidden: boolean }) {
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [checked, setChecked] = useState<Record<string, boolean>>({})
  return <section className="cert-panel" aria-label="실무 연습" hidden={hidden}>
    <p>실제 프로그램을 흉내 낸 화면 대신 작은 원본 자료를 직접 계산하고 판단합니다. 결과를 입력하면 이유를 확인할 수 있습니다.</p>
    <div className="cert-practicals">{track.practicals.map((problem) => <article key={problem.id} className="cert-practical">
      <h2>{problem.title}</h2>
      <pre tabIndex={0} aria-label={`${problem.title} 연습 자료`}>{problem.data}</pre>
      <p>{problem.prompt}</p>
      <form onSubmit={(event) => { event.preventDefault(); setChecked((current) => ({ ...current, [problem.id]: true })) }}>
        <label htmlFor={`cert-${problem.id}`}>결과 입력</label>
        <input id={`cert-${problem.id}`} value={answers[problem.id] ?? ''} onChange={(event) => {
          setAnswers((current) => ({ ...current, [problem.id]: event.target.value }))
          setChecked((current) => ({ ...current, [problem.id]: false }))
        }} autoComplete="off" />
        <button type="submit" disabled={!answers[problem.id]?.trim()}>결과 확인</button>
      </form>
      {checked[problem.id] && <p className={matchesPracticalAnswer(problem, answers[problem.id]) ? 'study-practice-correct' : 'study-practice-incorrect'} role="status">
        <strong>{matchesPracticalAnswer(problem, answers[problem.id]) ? '맞았습니다.' : '다시 확인해 보세요.'}</strong> {problem.explanation}
      </p>}
    </article>)}</div>
  </section>
}

function StudyMaterial({ track }: { track: CertificationTrack }) {
  return <section className="cert-panel cert-material" aria-label="학습 자료">
    <nav className="cert-toc" aria-label="과목 목차">{track.sections.map((section) => <a key={section.id} href={`#cert-${section.id}`}>{section.title}</a>)}</nav>
    <div className="cert-sections">{track.sections.map((section) => <article key={section.id} id={`cert-${section.id}`}>
      <h2>{section.title}</h2>
      <p>{section.concept}</p>
      {section.deepDive?.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
      {section.keyPoints && section.keyPoints.length > 0 && <>
        <h3>핵심 정리</h3>
        <ul className="cert-keypoints">{section.keyPoints.map((point) => <li key={point}>{point}</li>)}</ul>
      </>}
      {section.table && <div className="cert-table-wrap" role="region" aria-label={`${section.table.caption} (가로로 스크롤)`} tabIndex={0}>
        <table className="cert-table">
          <caption>{section.table.caption}</caption>
          <thead><tr>{section.table.head.map((cell) => <th key={cell} scope="col">{cell}</th>)}</tr></thead>
          <tbody>{section.table.rows.map((row) => <tr key={row.join('|')}>{row.map((cell, cellIndex) => cellIndex === 0
            ? <th key={cell} scope="row">{cell}</th>
            : <td key={`${cellIndex}-${cell}`}>{cell}</td>)}</tr>)}</tbody>
        </table>
      </div>}
      {section.examples && section.examples.length > 0 && <>
        <h3>기출 유형 예제</h3>
        <ol className="cert-examples">{section.examples.map((example) => <li key={example.problem}>
          <p>{example.problem}</p>
          <details><summary>풀이 보기</summary><p className="cert-solution">{example.solution}</p></details>
        </li>)}</ol>
      </>}
      <h3>예제로 확인</h3><p>{section.workedExample}</p>
      <h3>자주 틀리는 지점</h3><p>{section.commonMistake}</p>
    </article>)}</div>
  </section>
}

export function CertificationPractice({ trackId }: { trackId?: string }) {
  const [tab, setTab] = useState<'material' | 'written' | 'practical'>('material')
  // A practice tab stays mounted once opened (just hidden), so going back to 학습 자료 does not reset the quiz to question 1.
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set())
  const open = (next: 'material' | 'written' | 'practical') => { setTab(next); setOpened((current) => new Set(current).add(next)) }
  const load = trackId ? certificationLoaders[trackId] : undefined
  const loaded = useQuery({ queryKey: ['certification-track', trackId], queryFn: () => load!(), enabled: Boolean(load), staleTime: Infinity, retry: 1 })
  const track = loaded.data
  if (trackId && !load) return <p role="alert">해당 자격증 자료를 찾지 못했습니다. <Link to="/study/certifications">목록 보기</Link></p>
  if (!trackId) return <div className="cert-catalog">
    <p>자격증을 골라 과목별 자료를 읽고, 필기와 실무형 문제를 풀어 보세요.</p>
    <ul>{certificationCards.map((item) => <li key={item.id}>
      <Link to={`/study/certifications/${item.id}`}><strong>{item.title}</strong><span>{item.provider} · {item.focus}</span></Link>
    </li>)}</ul>
  </div>
  if (loaded.isError) return <p role="alert">자격증 자료를 불러오지 못했습니다. <button type="button" onClick={() => void loaded.refetch()}>다시 시도</button></p>
  if (!track) return <p role="status" className="cert-loading">자격증 자료를 불러오는 중…</p>
  return <div className="cert-course">
    <Link className="cert-back" to="/study/certifications">← 자격증 목록</Link>
    <header><h2>{track.title}</h2><p>{track.examNote}</p><a href={track.officialUrl} target="_blank" rel="noopener noreferrer">시행기관 안내 보기 ↗</a></header>
    <nav className="cert-tabs" aria-label="자격증 학습 단계">
      <button type="button" aria-current={tab === 'material' ? 'page' : undefined} onClick={() => open('material')}>학습 자료</button>
      <button type="button" aria-current={tab === 'written' ? 'page' : undefined} onClick={() => open('written')}>필기 연습</button>
      <button type="button" aria-current={tab === 'practical' ? 'page' : undefined} onClick={() => open('practical')}>실무 연습</button>
    </nav>
    {tab === 'material' && <StudyMaterial track={track} />}
    {opened.has('written') && <WrittenPractice key={track.id} track={track} hidden={tab !== 'written'} />}
    {opened.has('practical') && <PracticalPractice key={track.id} track={track} hidden={tab !== 'practical'} />}
  </div>
}

export default CertificationPractice
