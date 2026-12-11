import { useEffect, useRef, useState, type KeyboardEvent, type Ref } from 'react'
import type { CertificationSection, CertificationTrack } from './certificationTypes'
import { topicStats, type CertProgress } from './certificationProgress'

function Article({ section, questionCount, onPractice, headingRef }: { section: CertificationSection; questionCount: number; onPractice: () => void; headingRef: Ref<HTMLHeadingElement> }) {
  return <article id={`cert-${section.id}`}>
    <header className="cert-article-head">
      <h2 ref={headingRef} tabIndex={-1}>{section.title}</h2>
      {questionCount > 0 && <button type="button" className="cert-secondary" onClick={onPractice}>이 주제 문제 풀기 · {questionCount}문항</button>}
    </header>
    {section.keyPoints && section.keyPoints.length > 0 && <div className="cert-summary">
      <h3>핵심 정리</h3>
      <ul className="cert-keypoints">{section.keyPoints.map((point) => <li key={point}>{point}</li>)}</ul>
    </div>}
    <div className="cert-prose">
      <p>{section.concept}</p>
      {section.deepDive?.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
    </div>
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
    <div className="cert-callouts">
      <section><h3>예제로 확인</h3><p>{section.workedExample}</p></section>
      <section className="is-warn"><h3>자주 틀리는 지점</h3><p>{section.commonMistake}</p></section>
    </div>
  </article>
}

export function StudyMaterial({ track, progress, onPractice }: { track: CertificationTrack; progress: CertProgress; onPractice: (title: string) => void }) {
  const [index, setIndex] = useState(0)
  const heading = useRef<HTMLHeadingElement>(null)
  const first = useRef(true)
  const list = useRef<HTMLOListElement>(null)
  const stats = topicStats(track, progress)
  // The topic list, select and pager buttons all change the content under the pressed control; focus follows to the new heading
  // (which also scrolls it into view when the reader was far down the page).
  useEffect(() => {
    if (first.current) { first.current = false; return }
    heading.current?.focus()
  }, [index])
  const go = setIndex
  const onKeyDown = (event: KeyboardEvent) => {
    const keys: Record<string, number> = { ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity }
    if (!(event.key in keys)) return
    const buttons = [...(list.current?.querySelectorAll('button') ?? [])]
    const here = buttons.indexOf(document.activeElement as HTMLButtonElement)
    if (here < 0) return
    event.preventDefault()
    buttons[Math.max(0, Math.min(buttons.length - 1, Number.isFinite(keys[event.key]) ? here + keys[event.key] : keys[event.key] < 0 ? 0 : buttons.length - 1))]?.focus()
  }
  const section = track.sections[index]
  const row = stats[index]
  return <section className="cert-panel cert-material" aria-label="학습 자료">
    <nav className="cert-toc" aria-label="주제 목차">
      <label className="cert-topic-select">주제
        <select value={index} onChange={(event) => go(Number(event.target.value))}>
          {stats.map((item, i) => <option key={item.id} value={i}>{i + 1}. {item.title}{item.total > 0 ? ` (${item.correct}/${item.total})` : ''}</option>)}
        </select>
      </label>
      <ol ref={list} onKeyDown={onKeyDown}>{stats.map((item, i) => <li key={item.id}>
        <button type="button" aria-current={i === index ? 'true' : undefined} onClick={() => go(i)}>
          <span className="cert-topic-no" aria-hidden="true">{i + 1}</span>
          <span className="cert-topic-title">{item.title}</span>
          {item.total > 0 && <span className="cert-topic-meter" title={`필기 정답 ${item.correct}/${item.total}`}>
            <progress max={item.total} value={item.correct} aria-label={`${item.title} 정답`} /><small>{item.correct}/{item.total}</small>
          </span>}
        </button>
      </li>)}</ol>
    </nav>
    <div className="cert-sections">
      <Article key={section.id} section={section} questionCount={row.total} onPractice={() => onPractice(section.title)} headingRef={heading} />
      <div className="cert-pager">
        <button type="button" className="cert-secondary" disabled={index === 0} onClick={() => go(index - 1)}>← 이전 주제</button>
        <span>{index + 1} / {track.sections.length}</span>
        <button type="button" className="cert-secondary" disabled={index === track.sections.length - 1} onClick={() => go(index + 1)}>다음 주제 →</button>
      </div>
    </div>
  </section>
}
