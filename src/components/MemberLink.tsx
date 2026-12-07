import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { memberProfilePath } from '../utils/memberProfile'

/**
 * A member's name that opens their profile (/members/:studentId). Without a student id (an anonymous post, an API
 * that sends only names) it renders the plain name, so a caller can pass whatever it has.
 */
export default function MemberLink({ studentId, name, className = '', children, onNavigate }: {
  studentId?: string | null
  name: string
  className?: string
  children?: ReactNode
  onNavigate?: () => void
}) {
  if (!studentId) return <span className={className}>{children ?? name}</span>
  return (
    <Link
      to={memberProfilePath(studentId)}
      onClick={(event) => {
        // Names often sit inside a clickable row; opening the profile must not also open the row.
        event.stopPropagation()
        onNavigate?.()
      }}
      className={`${className} underline-offset-2 transition hover:text-[var(--app-accent-text)] hover:underline`}
      title={`${name} 님의 프로필 보기`}
    >
      {children ?? name}
    </Link>
  )
}
