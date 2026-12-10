import { useContext, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { AuthContext } from '../contexts/useAuth'
import { memberLabel, memberProfilePath } from '../utils/memberProfile'

/**
 * The one way to show another member: "60기 홍길동" as a link to their profile (/members/:studentId).
 * Plain text, same wording, when there is no student id (an anonymous post, a withdrawn member, an API that hides it)
 * or nobody is signed in (the profile page needs a login, so a guest would only bounce to it).
 * `dense` gives the link a 24px tall target for tables and tight lists.
 */
export default function MemberLink({ studentId, name, generation, className = '', children, onNavigate, dense = false }: {
  studentId?: string | null
  name: string
  generation?: string | number | null
  className?: string
  children?: ReactNode
  onNavigate?: () => void
  dense?: boolean
}) {
  const signedIn = Boolean((useContext(AuthContext) as { user?: unknown } | null)?.user)
  const label = memberLabel(name, generation)
  if (!studentId || !signedIn) return <span className={className}>{children ?? label}</span>
  return (
    <Link
      to={memberProfilePath(studentId)}
      onClick={(event) => {
        // A name inside a clickable row: opening the profile must not also open the row.
        event.stopPropagation()
        onNavigate?.()
      }}
      className={`${className} ${dense ? 'inline-flex min-h-6 max-w-full items-center' : ''} underline-offset-2 transition hover:text-[var(--app-accent-text)] hover:underline focus-visible:rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-accent-text)]`}
      title={`${label} 프로필 보기`}
    >
      {children ?? label}
    </Link>
  )
}
