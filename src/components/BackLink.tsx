import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'

/** The one "back" part of the club pages: arrow and label, same shape in every theme (the aligned layout draws `.page-back` as plain text). */
export default function BackLink({ to, onClick, className = '', style, children, ...rest }: {
  to?: string
  onClick?: () => void
  className?: string
  style?: CSSProperties
  children: React.ReactNode
  'data-reveal'?: boolean | string
  'aria-label'?: string
}) {
  const cls = `page-back apple-action-secondary inline-flex min-h-11 items-center justify-center gap-2 px-4 text-sm ${className}`
  const body = <><ArrowLeft size={15} aria-hidden="true" />{children}</>
  return to
    ? <Link to={to} className={cls} style={style} {...rest}>{body}</Link>
    : <button type="button" onClick={onClick} className={cls} style={style} {...rest}>{body}</button>
}
