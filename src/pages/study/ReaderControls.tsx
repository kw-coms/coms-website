import { useEffect, useRef } from 'react'
import { Check, X } from 'lucide-react'
import type { ReaderSettings, TocItem } from './reader'

type Props = {
  open: boolean
  onClose: () => void
  items: TocItem[]
  /** Id of the chapter on screen. */
  current: string
  /** Chapter ids the member has finished. */
  done: ReadonlySet<string>
  settings: ReaderSettings
  onSettings: (patch: Partial<ReaderSettings>) => void
  onGo: (id: string) => void
}

const SIZES: Array<{ value: ReaderSettings['size']; label: string }> = [
  { value: 0, label: '보통' }, { value: 1, label: '크게' }, { value: 2, label: '아주 크게' },
]

/** The 목차 / 읽기 설정 sheet, opened from the stepper. Chapters (and their sections) jump to the page that holds them. */
export default function ReaderControls({ open, onClose, items, current, done, settings, onSettings, onGo }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = dialog.current
    if (!node) return
    if (open && !node.open) {
      node.showModal()
      node.querySelector('[aria-current]')?.scrollIntoView({ block: 'center' })
    } else if (!open && node.open) node.close()
  }, [open])

  return (
    <dialog ref={dialog} className="reader-sheet" aria-labelledby="reader-sheet-title" onClose={onClose} onClick={(e) => { if (e.target === dialog.current) onClose() }}>
      <div className="reader-sheet-head">
        <h2 id="reader-sheet-title">읽기 도우미</h2>
        <button type="button" className="reader-icon" aria-label="닫기" onClick={onClose}><X size={18} aria-hidden="true" /></button>
      </div>
      <div className="reader-sheet-body">
        <section className="reader-sheet-toc" aria-label="목차">
          <h3>목차</h3>
          <ol>
            {items.map((item) => (
              <li key={item.id} className={item.sub ? 'sub' : undefined}>
                <a href={`#${item.id}`} aria-current={item.id === current ? 'location' : undefined} onClick={(e) => { e.preventDefault(); onClose(); onGo(item.id) }}>
                  <span>{item.title}</span>
                  {!item.sub && done.has(item.id) && <Check size={16} className="reader-sheet-done" role="img" aria-label="완료" />}
                </a>
              </li>
            ))}
          </ol>
        </section>
        <section aria-label="읽기 설정">
          <h3>글자 크기</h3>
          <div className="reader-seg" role="group" aria-label="글자 크기">
            {SIZES.map(({ value, label }) => (
              <button key={value} type="button" aria-pressed={settings.size === value} onClick={() => onSettings({ size: value })}>{label}</button>
            ))}
          </div>
          <h3>줄 너비</h3>
          <div className="reader-seg" role="group" aria-label="줄 너비">
            <button type="button" aria-pressed={!settings.wide} onClick={() => onSettings({ wide: false })}>보통</button>
            <button type="button" aria-pressed={settings.wide} onClick={() => onSettings({ wide: true })}>넓게</button>
          </div>
          <p className="reader-keys"><kbd>[</kbd> <kbd>]</kbd> 또는 <kbd>←</kbd> <kbd>→</kbd> 키로 이전 장 / 다음 장으로 이동합니다.</p>
        </section>
      </div>
    </dialog>
  )
}
