import type { CSSProperties, ReactNode } from 'react'
import KeyPlan from './KeyPlan'

// One sheet of the drawing set: border, grid references (columns 1-8, rows A-D) and a title block. The title block only prints
// facts: the sheet number and title, the date of the data it shows, the scale (NTS when the drawing is not to scale) and the
// revision, which is the club's own semester label.

const COLS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']
const ROWS = ['1', '2', '3', '4']
const MROWS = ['1', '2', '3', '4', '5', '6', '7', '8']

export type TitleBlock = { no: string; title: string; date: string; scale: string; rev: string }

export function Refs({ master = false }: { master?: boolean }) {
  if (master) {
    return (
      <>
        <ol className="bp-mrefs bp-mrefs--top" aria-hidden="true">{COLS.map((c) => <li key={c}>{c}</li>)}</ol>
        <ol className="bp-mrefs bp-mrefs--bottom" aria-hidden="true">{COLS.map((c) => <li key={c}>{c}</li>)}</ol>
        <ol className="bp-mrefs bp-mrefs--left" aria-hidden="true">{MROWS.map((c) => <li key={c}>{c}</li>)}</ol>
        <ol className="bp-mrefs bp-mrefs--right" aria-hidden="true">{MROWS.map((c) => <li key={c}>{c}</li>)}</ol>
      </>
    )
  }
  return (
    <>
      <ol className="bp-refs bp-refs--col bp-refs--top" aria-hidden="true">{COLS.map((c) => <li key={c}>{c}</li>)}</ol>
      <ol className="bp-refs bp-refs--col bp-refs--bottom" aria-hidden="true">{COLS.map((c) => <li key={c}>{c}</li>)}</ol>
      <ol className="bp-refs bp-refs--row bp-refs--left" aria-hidden="true">{ROWS.map((c) => <li key={c}>{c}</li>)}</ol>
      <ol className="bp-refs bp-refs--row bp-refs--right" aria-hidden="true">{ROWS.map((c) => <li key={c}>{c}</li>)}</ol>
    </>
  )
}

export function TitleBlockView({ tb, project, approved }: { tb: TitleBlock; project: string; approved?: ReactNode }) {
  return (
    <dl className="bp-tb" aria-label={`${tb.no} 표제란`}>
      <div className="bp-tb__wide"><dt>도면명</dt><dd>{project} · {tb.title}</dd></div>
      <div><dt>시트</dt><dd>{tb.no}</dd></div>
      <div><dt>작성일</dt><dd>{tb.date}</dd></div>
      <div><dt>축척</dt><dd>{tb.scale}</dd></div>
      <div><dt>개정</dt><dd>{tb.rev || '—'}</dd></div>
      {approved && <div className="bp-tb__wide bp-tb__approved"><dt>APPROVED BY · 후원</dt><dd>{approved}</dd></div>}
    </dl>
  )
}

/** The title block of a sheet that is not the last one on a phone: the same facts on one line (the set's full block is on the last sheet). */
export function TitleBlockLine({ tb, project }: { tb: TitleBlock; project: string }) {
  return <p className="bp-tbline" aria-label={`${tb.no} 표제란`}><b>{tb.no}</b> <span>{project} · {tb.title}</span> <span>{tb.date}</span></p>
}

export default function Sheet({ id, tb, project, heading, className = '', attrs, gridRef, notes = false, compact = false, approved, children }: {
  id: string
  tb: TitleBlock
  project: string
  heading: ReactNode
  className?: string
  attrs: { 'data-fs-section': string; className: string }
  gridRef?: string
  notes?: boolean
  compact?: boolean
  approved?: ReactNode
  children: ReactNode
}) {
  return (
    <section id={id} data-fs-section="" className={`bp-sheet ${className} ${attrs.className}`.trim()} aria-labelledby={`${id}-h`}>
      <div className="bp-sheet__paper">
        <i className="bp-sheet__grid" aria-hidden="true" />
        <Refs />
        <div className="bp-sheet__in">
          <div className="bp-sheet__head" style={{ '--i': 0 } as CSSProperties}>
            <span className="bp-no" aria-hidden="true">{tb.no}</span>
            {heading}
            {gridRef && <span className="bp-ref" aria-hidden="true">{gridRef}</span>}
            <KeyPlan active={id} notes={notes} />
          </div>
          {children}
          {compact ? <TitleBlockLine tb={tb} project={project} /> : <TitleBlockView tb={tb} project={project} approved={approved} />}
        </div>
      </div>
    </section>
  )
}
