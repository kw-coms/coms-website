import { useEffect, useRef } from 'react'
import { BookOpen, X } from 'lucide-react'
import type { ReaderSettings, TocItem } from './reader'

type Props = {
  items: TocItem[]
  current: string
  settings: ReaderSettings
  onSettings: (patch: Partial<ReaderSettings>) => void
  resume: TocItem | null
  onDismissResume: () => void
}

const SIZES: Array<{ value: ReaderSettings['size']; label: string }> = [
  { value: 0, label: '보통' }, { value: 1, label: '크게' }, { value: 2, label: '아주 크게' },
]

function goTo(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
}

/** Floating 목차 / 읽기 설정 sheet and the "이어서 읽기" notice. The sheet's chapter list is for narrow screens; wide ones keep the side TOC. */
export default function ReaderControls({ items, current, settings, onSettings, resume, onDismissResume }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const open = () => {
    dialog.current?.showModal()
    dialog.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'center' })
  }
  const close = () => dialog.current?.close()
  // Hide the resume notice as soon as the reader scrolls on by themselves.
  useEffect(() => {
    if (!resume) return
    const hide = () => { if (window.scrollY > 600) onDismissResume() }
    window.addEventListener('scroll', hide, { passive: true })
    return () => window.removeEventListener('scroll', hide)
  }, [resume, onDismissResume])

  return (
    <>
      {resume && (
        <div className="reader-resume" role="region" aria-label="이어서 읽기">
          <span>지난번에 읽던 <b>{resume.title}</b></span>
          <button type="button" className="apple-action-secondary" onClick={() => { goTo(resume.id); onDismissResume() }}>이어서 읽기</button>
          <button type="button" className="reader-icon" aria-label="이어서 읽기 안내 닫기" onClick={onDismissResume}><X size={16} aria-hidden="true" /></button>
        </div>
      )}
      <button type="button" className="reader-fab" onClick={open} aria-haspopup="dialog">
        <BookOpen size={18} aria-hidden="true" />
        <span className="reader-fab-narrow">목차</span>
        <span className="reader-fab-wide">읽기 설정</span>
      </button>
      <dialog ref={dialog} className="reader-sheet" aria-labelledby="reader-sheet-title" onClick={(e) => { if (e.target === dialog.current) close() }}>
        <div className="reader-sheet-head">
          <h2 id="reader-sheet-title">읽기 도우미</h2>
          <button type="button" className="reader-icon" aria-label="닫기" onClick={close}><X size={18} aria-hidden="true" /></button>
        </div>
        <div className="reader-sheet-body">
          <section className="reader-sheet-toc" aria-label="목차">
            <h3>목차</h3>
            <ol>
              {items.map((item) => (
                <li key={item.id} className={item.sub ? 'sub' : undefined}>
                  <a href={`#${item.id}`} aria-current={item.id === current ? 'location' : undefined} onClick={(e) => { e.preventDefault(); close(); goTo(item.id) }}>{item.title}</a>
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
            <p className="reader-keys"><kbd>[</kbd> <kbd>]</kbd> 키로 이전 장 / 다음 장으로 이동합니다.</p>
          </section>
        </div>
      </dialog>
    </>
  )
}
