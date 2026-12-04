import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { applyMarkdownFormat, type MarkdownFormat } from './teamProjects'

// Markdown for member-written submission text. It builds React elements and never HTML, so nothing a member
// types becomes markup, and a link only opens an http(s) or mailto URL. Lines keep their breaks, as the plain
// textarea did before. Exercise statements use their own smaller grammar (study/exercises/markdown.tsx).
// ponytail: flat lists only (indented items stay at one level); no tables or images.

const INLINE = /(`[^`\n]+`|\*\*[^*\n]+\*\*|~~[^~\n]+~~|\*[^*\s][^*\n]*\*|\[[^\]\n]+\]\([^)\s]+\)|https?:\/\/[^\s<>()]+)/g
const SAFE_URL = /^(?:https?:\/\/|mailto:)/i
const UL = /^\s*[-*+] +/
const OL = /^\s*(\d{1,2})[.)] +/  // two digits at most: "2025. 12. 4. 발표" is a date, not a list
const HR = /^ {0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/
const QUOTE = /^> ?/
// Quotes nest by recursion; past this depth a '>' line is plain text, so a body of 20000 '>' cannot blow the stack.
const MAX_QUOTE_DEPTH = 5
const BLOCK_START = /^(?:```|#{1,3} |> ?|\s*[-*+] +|\s*\d{1,2}[.)] +| {0,3}(?:-{3,}|\*{3,}|_{3,})\s*$)/

function link(href: string, label: ReactNode, key: string) {
  return <a key={key} href={href} target="_blank" rel="noreferrer noopener">{label}</a>
}

function inline(text: string, key: string, links = true): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0
  for (const match of text.matchAll(INLINE)) {
    const token = match[0]
    const at = match.index
    const k = `${key}.${at}`
    if (at > last) out.push(text.slice(last, at))
    last = at + token.length
    if (token.startsWith('`')) out.push(<code key={k}>{token.slice(1, -1)}</code>)
    else if (token.startsWith('**')) out.push(<strong key={k}>{inline(token.slice(2, -2), k, links)}</strong>)
    else if (token.startsWith('~~')) out.push(<del key={k}>{inline(token.slice(2, -2), k, links)}</del>)
    else if (token.startsWith('*')) out.push(<em key={k}>{inline(token.slice(1, -1), k, links)}</em>)
    // Inside a link label a URL stays text: no anchor inside an anchor.
    else if (!links) out.push(token)
    else if (token.startsWith('[')) {
      const split = token.indexOf('](')
      const href = token.slice(split + 2, -1)
      out.push(SAFE_URL.test(href) ? link(href, inline(token.slice(1, split), k, false), k) : token)
    } else {
      // A bare URL: sentence punctuation right after it is not part of the address.
      const url = token.replace(/[.,!?;:'"]+$/, '')
      out.push(link(url, url, k))
      if (url.length < token.length) out.push(token.slice(url.length))
    }
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

function listItem(text: string, key: string) {
  const task = /^\[([ xX])\] +(?=\S)/.exec(text)  // an empty box would be an unnamed checkbox
  if (!task) return <li key={key}>{inline(text, key)}</li>
  return (
    <li key={key} className="md-task">
      <label><input type="checkbox" defaultChecked={task[1] !== ' '} disabled /> {inline(text.slice(task[0].length), key)}</label>
    </li>
  )
}

function blocks(text: string, prefix = '', depth = 0): ReactNode[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const nodes: ReactNode[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    const key = `${prefix}${i}`
    if (!line.trim()) { i++; continue }
    if (line.startsWith('```')) {
      const code: string[] = []
      i++
      while (i < lines.length && !lines[i].startsWith('```')) code.push(lines[i++])
      i++
      nodes.push(<pre key={key}><code>{code.join('\n')}</code></pre>)
      continue
    }
    const heading = /^(#{1,3}) +(.*)$/.exec(line)
    if (heading) {
      // Submissions sit under an h3, so # starts at h4.
      const Tag = (['h4', 'h5', 'h6'] as const)[heading[1].length - 1]
      nodes.push(<Tag key={key}>{inline(heading[2], key)}</Tag>)
      i++
      continue
    }
    if (HR.test(line)) { nodes.push(<hr key={key} />); i++; continue }
    if (depth < MAX_QUOTE_DEPTH && QUOTE.test(line)) {
      const quote: string[] = []
      while (i < lines.length && QUOTE.test(lines[i])) quote.push(lines[i++].replace(QUOTE, ''))
      nodes.push(<blockquote key={key}>{blocks(quote.join('\n'), `${key}q`, depth + 1)}</blockquote>)
      continue
    }
    if (UL.test(line)) {
      const items: ReactNode[] = []
      while (i < lines.length && UL.test(lines[i])) { items.push(listItem(lines[i].replace(UL, ''), `${prefix}${i}`)); i++ }
      nodes.push(<ul key={key}>{items}</ul>)
      continue
    }
    const ordered = OL.exec(line)
    if (ordered) {
      const items: ReactNode[] = []
      while (i < lines.length && OL.test(lines[i])) { items.push(listItem(lines[i].replace(OL, ''), `${prefix}${i}`)); i++ }
      const start = Number(ordered[1])
      nodes.push(<ol key={key} start={start === 1 ? undefined : start}>{items}</ol>)
      continue
    }
    // The first line is always taken, so a line no branch above handled (a '>' past MAX_QUOTE_DEPTH) still moves i on.
    const paragraph: string[] = [lines[i++]]
    while (i < lines.length && lines[i].trim() && !BLOCK_START.test(lines[i])) paragraph.push(lines[i++])
    nodes.push(<p key={key}>{paragraph.flatMap((text, n) => n ? [<br key={`${key}br${n}`} />, ...inline(text, `${key}.${n}`)] : inline(text, `${key}.${n}`))}</p>)
  }
  return nodes
}

export function MarkdownText({ text, className = '' }: { text: string; className?: string }) {
  return <div className={`md-body ${className}`}>{blocks(text)}</div>
}

const TOOLS: { format: MarkdownFormat; label: string; text: ReactNode; shortcut?: string }[] = [
  { format: 'bold', label: '굵게', text: <b>B</b>, shortcut: 'B' },
  { format: 'italic', label: '기울임', text: <i>I</i>, shortcut: 'I' },
  { format: 'code', label: '코드', text: '</>' },
  { format: 'link', label: '링크', text: '링크', shortcut: 'K' },
  { format: 'heading', label: '제목', text: '제목' },
  { format: 'list', label: '목록', text: '목록' },
  { format: 'task', label: '할 일 목록', text: '할 일' },
  { format: 'quote', label: '인용', text: '인용' },
]

interface EditorProps {
  label: string
  value: string
  onChange: (value: string) => void
  maxLength?: number
  rows?: number
  placeholder?: string
}

/** A textarea with a markdown toolbar and a preview of what readers will see. */
export function MarkdownEditor({ label, value, onChange, maxLength, rows = 8, placeholder }: EditorProps) {
  const [preview, setPreview] = useState(false)
  const [tooLong, setTooLong] = useState(false)
  const ref = useRef<HTMLTextAreaElement>(null)
  const id = useId()

  const format = (kind: MarkdownFormat) => {
    const el = ref.current
    if (!el) return
    const next = applyMarkdownFormat(value, el.selectionStart, el.selectionEnd, kind)
    if (maxLength && next.value.length > maxLength) { setTooLong(true); return }
    setTooLong(false)
    onChange(next.value)
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(next.start, next.end) })
  }
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return
    // event.code, not event.key: with a Korean layout or IME the key is a jamo or 'Process'.
    const tool = TOOLS.find((item) => item.shortcut && event.code === `Key${item.shortcut}`)
    if (tool) { event.preventDefault(); format(tool.format) }
  }

  return (
    <div className="md-editor">
      <div className="md-editor-bar">
        <label htmlFor={`${id}-text`} className="text-sm font-semibold">{label}</label>
        <div className="md-editor-modes">
          <button type="button" aria-pressed={!preview} onClick={() => setPreview(false)}>작성</button>
          <button type="button" aria-pressed={preview} onClick={() => setPreview(true)}>미리보기</button>
        </div>
      </div>
      {preview && (
        <div className="md-editor-preview" aria-label={`${label} 미리보기`} role="region">
          {value.trim() ? <MarkdownText text={value} className="text-sm leading-7" /> : <p className="text-sm text-[var(--app-muted)]">미리 볼 내용이 없습니다.</p>}
        </div>
      )}
      {/* Hidden, not unmounted, in preview: the label keeps its control and the textarea keeps selection and undo. */}
      <div className="md-editor-tools" role="toolbar" aria-label="마크다운 서식" aria-controls={`${id}-text`} hidden={preview}>
        {TOOLS.map((tool) => (
          <button key={tool.format} type="button" aria-label={tool.label} title={tool.shortcut ? `${tool.label} (Ctrl/⌘+${tool.shortcut})` : tool.label} onClick={() => format(tool.format)}>{tool.text}</button>
        ))}
      </div>
      <textarea
        ref={ref}
        id={`${id}-text`}
        className="tp-input md-editor-input"
        hidden={preview}
        rows={rows}
        maxLength={maxLength}
        value={value}
        onChange={(event) => { setTooLong(false); onChange(event.target.value) }}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        aria-describedby={`${id}-hint`}
      />
      <p className="md-editor-hint text-[var(--app-danger)]" role="status">{tooLong ? `${maxLength}자를 넘어 서식을 넣지 못했습니다.` : ''}</p>
      <p id={`${id}-hint`} className="md-editor-hint">마크다운을 쓸 수 있어요. **굵게**, `코드`, # 제목, - 목록, - [ ] 할 일, [링크](https://…)</p>
    </div>
  )
}
