import type { ComponentProps, ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { useCineReveal } from '../hooks/useSceneProgress'
import BackLink from './BackLink'

type Props = Omit<ComponentProps<'h1'>, 'action'> & {
  /** The one main button of the page, on the title line. */
  action?: ReactNode
  /** Only what changes what the visitor does: who can see it, until when, what is needed. */
  note?: ReactNode
  /** The upper line of a page that has no section tabs: one link to where it really goes. */
  back?: { to?: string; onClick?: () => void; label: ReactNode }
}

/** The one title block of the inner pages: back line, title with its button, condition line (styles/page-frame.css). */
export default function PageHeading({ children, className = '', action, note, back, ...props }: Props) {
  const { pathname } = useLocation()
  // Keyed by route, not by children (a new object every render), so the observer is not rebuilt on each render.
  useCineReveal(pathname)
  return (
    <div className="page-heading cine-root">
      {back && <BackLink to={back.to} onClick={back.onClick}>{back.label}</BackLink>}
      <div className="page-title-row">
        <h1 {...props} className={`page-title cine-lines ${className}`}>
          <span className="cine-m"><span>{children}</span></span>
        </h1>
        {action && <div className="page-action">{action}</div>}
      </div>
      {note && <p className="page-note">{note}</p>}
    </div>
  )
}
