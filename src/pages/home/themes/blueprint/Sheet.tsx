import type { CSSProperties, ReactNode } from 'react'

// One sheet of the drawing set: border, grid references (columns 1-8, rows A-D) and a title block. The title block only prints
// facts: the sheet number and title, the date of the data it shows, the scale (NTS when the drawing is not to scale) and the
// revision, which is the club's own semester label.

const COLS = ['1', '2', '3', '4', '5', '6', '7', '8']
const ROWS = ['A', 'B', 'C', 'D']

export type TitleBlock = { no: string; title: string; date: string; scale: string; rev: string }

export function Refs() {
  return (
    <>
      <ol className="bp-refs bp-refs--col bp-refs--top" aria-hidden="true">{COLS.map((c) => <li key={c}>{c}</li>)}</ol>
      <ol className="bp-refs bp-refs--col bp-refs--bottom" aria-hidden="true">{COLS.map((c) => <li key={c}>{c}</li>)}</ol>
      <ol className="bp-refs bp-refs--row bp-refs--left" aria-hidden="true">{ROWS.map((c) => <li key={c}>{c}</li>)}</ol>
      <ol className="bp-refs bp-refs--row bp-refs--right" aria-hidden="true">{ROWS.map((c) => <li key={c}>{c}</li>)}</ol>
    </>
  )
}

export function TitleBlockView({ tb, project }: { tb: TitleBlock; project: string }) {
  return (
    <dl className="bp-tb" aria-label={`${tb.no} 표제란`}>
      <div className="bp-tb__wide"><dt>도면명</dt><dd>{project} · {tb.title}</dd></div>
      <div><dt>시트</dt><dd>{tb.no}</dd></div>
      <div><dt>작성일</dt><dd>{tb.date}</dd></div>
      <div><dt>축척</dt><dd>{tb.scale}</dd></div>
      <div><dt>개정</dt><dd>{tb.rev || '—'}</dd></div>
    </dl>
  )
}

export default function Sheet({ id, tb, project, heading, className = '', attrs, children }: {
  id: string
  tb: TitleBlock
  project: string
  heading: ReactNode
  className?: string
  attrs: { 'data-fs-section': string; className: string }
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
          </div>
          {children}
          <TitleBlockView tb={tb} project={project} />
        </div>
      </div>
    </section>
  )
}
