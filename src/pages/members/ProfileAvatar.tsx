import { profileColor, profileInitials } from '../../utils/memberProfile'

/** The member's initials on their profile color; there is no photo upload. */
export default function ProfileAvatar({ name, color, size = 'md' }: { name: string; color?: string | null; size?: 'md' | 'lg' }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 select-none items-center justify-center rounded-full font-black text-white shadow-[0_0_0_3px_var(--app-surface),0_0_0_4px_var(--app-hairline)] ${size === 'lg' ? 'size-20 text-2xl sm:size-24 sm:text-3xl' : 'size-12 text-base'}`}
      style={{ background: profileColor(color) }}
    >
      {profileInitials(name)}
    </span>
  )
}
