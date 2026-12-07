import { useMemo, useRef, type KeyboardEvent } from 'react'
import { tokenize } from './highlightJs'

type Props = {
  value: string
  onChange: (value: string) => void
  onSubmit: () => void
  readOnly?: boolean
  /** Fires when the visitor first touches the editor (used to cut the typing intro short). */
  onTouch?: () => void
  label: string
}

const HIDDEN_NEWLINE_FIX = '​'

/**
 * A textarea laid over a highlighted copy of its own text. Tab indents; Escape releases it so the next Tab
 * leaves the editor (no keyboard trap).
 */
export default function CodeEditor({ value, onChange, onSubmit, readOnly = false, onTouch, label }: Props) {
  const area = useRef<HTMLTextAreaElement | null>(null)
  const trapTab = useRef(true)
  const lines = value.split('\n').length
  const gutter = useMemo(() => Array.from({ length: lines }, (_, i) => i + 1).join('\n'), [lines])
  const highlighted = useMemo(() => tokenize(value).map((token, i) => (token.kind === 'plain'
    ? token.text
    : <span key={i} className={`lj-tok lj-tok--${token.kind}`}>{token.text}</span>)), [value])

  const insert = (text: string) => {
    const el = area.current
    if (!el) return
    el.focus()
    // execCommand keeps the browser's undo stack; the fallback covers engines that no longer support it.
    if (!document.execCommand('insertText', false, text)) {
      const start = el.selectionStart
      el.setRangeText(text, start, el.selectionEnd, 'end')
      onChange(el.value)
    }
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') { event.preventDefault(); onSubmit(); return }
    if (event.key === 'Escape') { trapTab.current = false; return }
    if (event.key === 'Tab' && trapTab.current && !event.shiftKey && !readOnly) { event.preventDefault(); insert('  '); return }
    if (event.key !== 'Tab' && event.key !== 'Shift') trapTab.current = true
    if (event.key === 'Enter' && !event.nativeEvent.isComposing && !readOnly) {
      const el = event.currentTarget
      const before = el.value.slice(0, el.selectionStart)
      const lineStart = before.lastIndexOf('\n') + 1
      const line = before.slice(lineStart)
      const indent = /^[ \t]*/.exec(line)?.[0] ?? ''
      event.preventDefault()
      insert('\n' + indent + (/[{([]\s*$/.test(line) ? '  ' : ''))
    }
  }

  return (
    <div className="lj-ed" onPointerDown={(e) => { if (e.target !== area.current) area.current?.focus() }}>
      <pre className="lj-gut" aria-hidden="true">{gutter}</pre>
      <div className="lj-edbody">
        <pre className="lj-hl" aria-hidden="true">{highlighted}{value.endsWith('\n') ? HIDDEN_NEWLINE_FIX : ''}</pre>
        <textarea
          ref={area}
          className="lj-src"
          value={value}
          readOnly={readOnly}
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
          wrap="off"
          aria-label={label}
          onFocus={onTouch}
          onPointerDown={onTouch}
          onKeyDown={(e) => { onTouch?.(); onKeyDown(e) }}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
    </div>
  )
}
