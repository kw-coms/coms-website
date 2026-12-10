import MemberLink from '../../components/MemberLink'

// Renders the post author's display name. Links to the member profile only when
// authorProfileId is present — anonymous posts (null profileId) must never link.
export default function AuthorName({ post, className = '', onNavigate }: {
  post?: { authorDisplayName?: string; authorName?: string; authorProfileId?: string | null; [key: string]: unknown } | null
  className?: string
  onNavigate?: () => void
}) {
  const name = post?.authorDisplayName || post?.authorName || ''
  return <MemberLink profileId={post?.authorProfileId} name={name} className={className} onNavigate={onNavigate} />
}
