import { useState, type ReactNode } from 'react'
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react'

const PANEL_KEY = 'coms-judge-statement-panel'
const readPanel = () => { try { return window.localStorage.getItem(PANEL_KEY) === '1' } catch { return false } }

/**
 * 제출: a toolbar, a tall editor, the run buttons and stdin beside the run output.
 * The statement can open in a side panel (about 40%); the choice is remembered and the panel starts closed.
 */
export default function SubmitScreen({ languages, saveStatus, settings, statement, sharedNotice, editor, actions, stdin, results }: {
  languages: ReactNode; saveStatus: ReactNode; settings: ReactNode; statement: ReactNode
  sharedNotice: ReactNode; editor: ReactNode; actions: ReactNode; stdin: ReactNode; results: ReactNode
}) {
  const [open, setOpen] = useState(readPanel)
  const toggle = () => setOpen((value) => {
    try { window.localStorage.setItem(PANEL_KEY, value ? '0' : '1') } catch { /* the choice then lasts for this visit only */ }
    return !value
  })
  const Icon = open ? PanelLeftClose : PanelLeftOpen
  return <div className="pj-submit" data-panel={open || undefined}>
    <div className="pj-toolbar">
      {languages}
      {saveStatus}
      <span className="pj-grow" />
      {settings}
      <button type="button" className="pj-toggle" aria-pressed={open} aria-controls={open ? 'pj-panel' : undefined} onClick={toggle}><Icon size={16} aria-hidden="true" />{open ? '문제 접기' : '문제 펼치기'}</button>
    </div>
    <div className="pj-split">
      {open && <aside id="pj-panel" className="pj-panel" aria-label="문제 보기">{statement}</aside>}
      <section id="judge-workspace" className="pj-work" aria-label="코드 작성 및 실행">
        {sharedNotice}
        <div id="judge-code" className="pj-editor">{editor}</div>
        <div className="pj-run">
          <div className="ex-actions">{actions}</div>
          <p className="ex-shortcuts">⌘/Ctrl+Enter 실행, ⌘/Ctrl+Shift+Enter 제출</p>
        </div>
        <div className="pj-io-pair">{stdin}{results}</div>
      </section>
    </div>
  </div>
}
