import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { createEditor, type PgEditor } from '../playground/editor'
import type { EditorAppearance } from './editorAppearance'
import type { CaseVerdict } from './grade'
import { formatAgo } from './submissions'
import { LANG_NAMES, type ExLang } from './types'

/** The CodeMirror host: recreated per language, always reading the newest handlers. */
export function CodePane({ lang, initial, appearance, editorRef, onChange, onRun, onSubmit }: {
  lang: ExLang; initial: string; editorRef: React.RefObject<PgEditor | null>
  appearance: EditorAppearance
  onChange(value: string): void; onRun(): void; onSubmit(): void
}) {
  const host = useRef<HTMLDivElement>(null)
  const latest = useRef({ initial, appearance })
  const handlers = useRef({ onChange, onRun, onSubmit })
  useEffect(() => { latest.current = { initial, appearance } }, [initial, appearance])
  useEffect(() => { handlers.current = { onChange, onRun, onSubmit } }, [onChange, onRun, onSubmit])
  useEffect(() => {
    let disposed = false
    let editor: PgEditor | null = null
    if (host.current) void createEditor({
      parent: host.current, lang, label: `${LANG_NAMES[lang]} 코드 편집기`,
      get doc() { return latest.current.initial }, get appearance() { return latest.current.appearance },
      onChange: (value) => handlers.current.onChange(value),
      onRun: () => handlers.current.onRun(), onSubmit: () => handlers.current.onSubmit(),
    }).then((instance) => {
      if (disposed) instance.destroy()
      else { editor = instance; editorRef.current = instance }
    })
    return () => { disposed = true; editor?.destroy(); if (editorRef.current === editor) editorRef.current = null }
  }, [lang, editorRef])
  useEffect(() => { editorRef.current?.setAppearance(appearance) }, [appearance, editorRef])
  return <div ref={host} className="ex-editor" />
}

export function OutputBox({ title, value }: { title: string; value: string }) {
  return <div className="ex-output-box"><strong>{title}</strong><pre>{value || '(없음)'}</pre></div>
}

/** One row per private test. The result arrives whole; the rows show one after another (judge-workspace.css), as the browser judge's cases do. */
export function VerdictCaseList({ cases }: { cases: CaseVerdict[] }) {
  return <ol className="judge-verdict-list">{cases.map((test, row) => <li key={test.index} data-result={test.verdict} style={{ '--i': row } as CSSProperties}>테스트 {test.index + 1}<strong>{test.label}</strong></li>)}</ol>
}

export function CaseDetails({ cases, label }: { cases: CaseVerdict[]; label: string }) {
  return <>{cases.map((test) => <details className="ex-case" key={test.index} open={test.verdict !== 'correct'}><summary>{label} {test.index + 1} · {test.label}</summary><div><OutputBox title="입력" value={test.input} /><OutputBox title="기대 출력" value={test.expected} /><OutputBox title="실제 출력" value={test.actual} />{test.stderr && <OutputBox title="오류 출력" value={test.stderr} />}{test.diff.length > 0 && <pre className="ex-diff">{test.diff.map((line) => `${line.kind === 'add' ? '+ ' : line.kind === 'del' ? '- ' : '  '}${line.text}`).join('\n')}</pre>}</div></details>)}</>
}

export function SaveStatus({ at, paused }: { at: number | null; paused: boolean }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15_000)
    return () => window.clearInterval(timer)
  }, [])
  return <span className="judge-save-status">{paused ? '공유된 코드는 저장하지 않아요' : at === null ? '입력하면 자동 저장돼요' : `자동 저장됨 · ${formatAgo(at, Math.max(now, at))}`}</span>
}
