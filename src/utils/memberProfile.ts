// Choices of the member profile editor. The backend (MemberProfileService) holds the same lists and is the one
// that decides; these only drive the form and the display.
import { findStudy } from '../pages/study/studies.ts'

/** The address of a member's profile: the public profile id, never the student id. */
export const PROFILE_ID_PATTERN = /^[abcdefghjkmnpqrstvwxyz][abcdefghjkmnpqrstvwxyz23456789]{9}$/

export function memberProfilePath(profileId: string) {
  return `/members/${encodeURIComponent(profileId)}`
}

/**
 * "60기 홍길동": the generation in front of the name so two members with the same name can be told apart. Without a
 * usable generation (alumni, staff, old accounts) it is the name alone, never "null기" or "0기". A name that already
 * starts with its generation (the community's authorDisplayName) is left as it is.
 */
export function memberLabel(name: string, generation?: string | number | null) {
  const trimmed = (name ?? '').trim()
  const digits = String(generation ?? '').trim().replace(/기$/, '')
  if (!/^\d{1,3}$/.test(digits) || Number(digits) < 1) return trimmed
  const prefix = `${Number(digits)}기`
  return trimmed === prefix || trimmed.startsWith(`${prefix} `) ? trimmed : `${prefix} ${trimmed}`
}

export const PROFILE_INTERESTS = ['알고리즘', '웹', '앱', '보안', 'CTF', '리버싱', '포렌식', 'AI', '게임', '임베디드', '디자인', '인프라']
export const MAX_INTERESTS = 5
export const MAX_LINKS = 8
export const MAX_FEATURED_BADGES = 3
export const HEADLINE_MAX = 60
export const BIO_MAX = 500
// Per link type, counted as the server counts them (MemberProfileService.MAX_URL / MAX_EMAIL): a web address up to
// 200 characters, an email address up to 254, the mailto: in front not counted whether typed or added.
export const LINK_URL_MAX = 200
export const EMAIL_ADDRESS_MAX = 254

// The server checks each type's hosts (MemberProfileService.LINK_HOSTS); EMAIL is a mailto: address.
export const PROFILE_LINK_TYPES = [
  { value: 'GITHUB', label: 'GitHub', placeholder: 'https://github.com/아이디' },
  { value: 'INSTAGRAM', label: 'Instagram', placeholder: 'https://instagram.com/아이디' },
  { value: 'EMAIL', label: '이메일', placeholder: 'name@example.com' },
  { value: 'TISTORY', label: '티스토리', placeholder: 'https://아이디.tistory.com' },
  { value: 'VELOG', label: 'velog', placeholder: 'https://velog.io/@아이디' },
  { value: 'BLOG', label: '블로그', placeholder: 'https://' },
  { value: 'LINKEDIN', label: 'LinkedIn', placeholder: 'https://linkedin.com/in/아이디' },
  { value: 'YOUTUBE', label: 'YouTube', placeholder: 'https://youtube.com/@채널' },
  { value: 'BOJ', label: '백준/solved.ac', placeholder: 'https://solved.ac/profile/아이디' },
  { value: 'NOTION', label: 'Notion', placeholder: 'https://아이디.notion.site' },
  { value: 'WEBSITE', label: '웹사이트', placeholder: 'https://' },
] as const

/** The first version's 기타 is a website now. */
export function linkTypeOption(type: string) {
  return PROFILE_LINK_TYPES.find((option) => option.value === (type === 'OTHER' ? 'WEBSITE' : type)) ?? PROFILE_LINK_TYPES[PROFILE_LINK_TYPES.length - 1]
}

const EMAIL_ADDRESS = /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/

/** What the editor sends for a link: an email address becomes mailto:, anything else is trimmed. */
export function linkUrlForSave(type: string, value: string) {
  const trimmed = value.trim()
  return type === 'EMAIL' && !/^mailto:/i.test(trimmed) ? `mailto:${trimmed}` : trimmed
}

/** The second check before a link becomes an <a href>: https for every type, one plain mailto: address for EMAIL. */
export function isSafeLink(type: string, value: string) {
  if (type !== 'EMAIL') return value.length <= LINK_URL_MAX && isHttpsUrl(value)
  const match = /^mailto:(.+)$/i.exec(value)
  return Boolean(match) && match![1].length <= EMAIL_ADDRESS_MAX && EMAIL_ADDRESS.test(match![1])
}

/** How long the link field may get as typed: an email address may carry a mailto: in front, which is not counted. */
export function linkInputMax(type: string, typed: string) {
  return type === 'EMAIL' ? EMAIL_ADDRESS_MAX + (/^\s*mailto:/i.test(typed) ? 'mailto:'.length : 0) : LINK_URL_MAX
}

// Tailwind's 700 shades: white initials on each keep at least 4.5:1, and the circle still reads on the dark theme.
// The one place with raw colours on purpose: these are the member's own pick, stored by name on the
// server and the same in both themes, not site chrome, so they do not follow the --app-* tokens.
export const PROFILE_COLORS: Record<string, { label: string; value: string }> = {
  blue: { label: '파랑', value: '#1d4ed8' },
  sky: { label: '하늘', value: '#0369a1' },
  teal: { label: '청록', value: '#0f766e' },
  green: { label: '초록', value: '#15803d' },
  amber: { label: '호박', value: '#b45309' },
  rose: { label: '장미', value: '#be123c' },
  violet: { label: '보라', value: '#6d28d9' },
  slate: { label: '먹', value: '#334155' },
}

export function profileColor(token?: string | null) {
  return (PROFILE_COLORS[token ?? ''] ?? PROFILE_COLORS.blue).value
}

/** A Korean name shows its given name (the last two syllables); other names their first letters. */
export function profileInitials(name?: string | null) {
  const trimmed = (name ?? '').trim()
  if (!trimmed) return '?'
  if (/^[가-힣]+$/.test(trimmed)) return trimmed.length >= 3 ? trimmed.slice(-2) : trimmed
  const words = trimmed.split(/\s+/).filter(Boolean)
  return words.slice(0, 2).map((word) => [...word][0]).join('').toUpperCase()
}

/** The server only stores https links; this repeats the check before a link becomes an <a href>. */
export function isHttpsUrl(value: string) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password && url.port !== '0'
  } catch {
    return false
  }
}

export function linkDisplay(value: string) {
  if (/^mailto:/i.test(value)) return value.slice('mailto:'.length).replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, '')
  let label = value
  try {
    const url = new URL(value)
    let path = url.pathname
    // A path that does not decode (%FF) is shown encoded rather than dropping back to the raw value.
    try { path = decodeURI(path) } catch { /* keep it encoded */ }
    label = `${url.hostname.replace(/^www\./, '')}${path === '/' ? '' : path.replace(/\/$/, '')}`
  } catch { /* not a URL: the value itself, cleaned below */ }
  // Decoding turns %E2%80%AE back into a direction override: every label drops control and format
  // characters and the line and paragraph separators.
  return label.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, '')
}

/** A study badge names its course; the server only knows the course id. */
export function badgeLabel(badge: { id: string; kind: string; label: string }) {
  if (badge.kind !== 'STUDY') return badge.label
  const study = findStudy(badge.id.slice('study:'.length))
  return study ? `${study.title} 완주` : badge.label
}

/**
 * The square of a photo the avatar editor keeps, in the photo's own pixels. `zoom` 1 is the largest square that fits;
 * (centerX, centerY) is where the member dragged the middle to. The square never leaves the photo.
 */
export function avatarCrop(width: number, height: number, zoom: number, centerX: number, centerY: number) {
  const size = Math.min(width, height) / Math.max(1, zoom)
  const clamp = (value: number, max: number) => Math.max(0, Math.min(max, value))
  return { x: clamp(centerX - size / 2, width - size), y: clamp(centerY - size / 2, height - size), size }
}
