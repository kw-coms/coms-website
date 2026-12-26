import { MiniMarkdown } from './markdown'
import CopyButton from './CopyButton'
import type { Exercise } from './types'

/** The statement column: 문제, 입력, 출력, each example as an input/output pair, and the source when the problem has one. */
export default function ProblemStatement({ problem, onRunExample, runDisabled }: {
  problem: Exercise; onRunExample(stdin: string): void; runDisabled: boolean
}) {
  return <div id="judge-statement" className="pj-statement ex-statement" role="region" aria-label="문제 설명">
    <section><h2>문제</h2><MiniMarkdown text={problem.statement} /></section>
    {problem.constraints && <section><h2>제한 조건</h2><MiniMarkdown text={problem.constraints} /></section>}
    {problem.inputSpec && <section><h2>입력</h2><MiniMarkdown text={problem.inputSpec} /></section>}
    {problem.outputSpec && <section><h2>출력</h2><MiniMarkdown text={problem.outputSpec} /></section>}
    {problem.examples.map((example, index) => <section className="pj-example" key={index}>
      <div className="pj-io">
        <div className="pj-io-head"><h2>예제 입력 {index + 1}</h2><CopyButton name={`예제 입력 ${index + 1}`} text={example.stdin} /></div>
        <pre tabIndex={0}>{example.stdin || ' '}</pre>
      </div>
      <div className="pj-io">
        <div className="pj-io-head"><h2>예제 출력 {index + 1}</h2><CopyButton name={`예제 출력 ${index + 1}`} text={example.expected} /></div>
        <pre tabIndex={0}>{example.expected || ' '}</pre>
      </div>
      <div className="pj-example-foot">
        <button type="button" onClick={() => onRunExample(example.stdin)} disabled={runDisabled}>이 예제로 실행</button>
        {example.explain && <p>{example.explain}</p>}
      </div>
    </section>)}
    {problem.sourceId !== undefined && <section><h2>출처</h2><p>DailyCoding {problem.sourceId}번</p></section>}
  </div>
}
