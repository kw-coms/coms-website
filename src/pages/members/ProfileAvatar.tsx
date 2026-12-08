import { apiUrl } from '../../services/apiClient'
import { profileColor, profileInitials } from '../../utils/memberProfile'

const SIZES = { sm: 'size-9 text-sm', md: 'size-12 text-base', lg: 'size-20 text-2xl sm:size-24 sm:text-3xl' }

/**
 * The member's photo when they uploaded one, otherwise their initials on their profile colour. The colour is the
 * member's own pick from PROFILE_COLORS, the same in light and dark, so the initials stay white.
 */
export default function ProfileAvatar({ name, color, size = 'md', src, className = '' }: {
  name: string
  color?: string | null
  size?: keyof typeof SIZES
  /** A server address (/api/members/…/avatar) or a local preview (blob:). */
  src?: string | null
  className?: string
}) {
  const box = `inline-flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full font-bold text-white ${SIZES[size]} ${className}`
  if (src) {
    return <img src={src.startsWith('/api/') ? apiUrl(src) : src} alt="" aria-hidden="true" className={`${box} object-cover`} decoding="async" />
  }
  return (
    <span aria-hidden="true" className={box} style={{ background: profileColor(color) }}>
      {profileInitials(name)}
    </span>
  )
}
