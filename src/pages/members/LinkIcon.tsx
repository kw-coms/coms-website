import { BookOpen, Github, Globe, Instagram, Linkedin, Mail, Youtube, type LucideIcon } from 'lucide-react'

const LUCIDE: Record<string, LucideIcon> = {
  GITHUB: Github, INSTAGRAM: Instagram, EMAIL: Mail, LINKEDIN: Linkedin, YOUTUBE: Youtube, BLOG: BookOpen, WEBSITE: Globe, OTHER: Globe,
}

// Services lucide has no mark for: a letter in a rounded square, drawn with the icon's own stroke so it sits in the row.
const LETTERS: Record<string, string> = { TISTORY: 'T', VELOG: 'V', BOJ: 'B', NOTION: 'N' }

/** The icon for a profile link type, decorative: the link's own label names it. */
export default function LinkIcon({ type, size = 16 }: { type: string; size?: number }) {
  const Icon = LUCIDE[type]
  if (Icon) return <Icon size={size} aria-hidden="true" />
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <text x="12" y="16.5" textAnchor="middle" fontSize="12" fontWeight="700" fill="currentColor" stroke="none" fontFamily="system-ui, sans-serif">{LETTERS[type] ?? '·'}</text>
    </svg>
  )
}
