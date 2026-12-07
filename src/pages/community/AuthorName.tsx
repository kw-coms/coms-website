import MemberLink from '../../components/MemberLink'

// Renders the post author's display name. Links to the member profile only when
// authorStudentId is present — anonymous posts (null studentId) must never link.
export default function AuthorName({ post, className = '', onNavigate }: {
  post?: { authorDisplayName?: string; authorName?: string; authorStudentId?: string | null; [key: string]: unknown } | null
  className?: string
  onNavigate?: () => void
}) {
  const name = post?.authorDisplayName || post?.authorName || ''
  return <MemberLink studentId={post?.authorStudentId} name={name} className={className} onNavigate={onNavigate} />
}
