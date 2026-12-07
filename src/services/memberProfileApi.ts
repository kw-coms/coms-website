import { request } from './apiClient'

export type ProfileLinkType = 'GITHUB' | 'BLOG' | 'BOJ' | 'OTHER'
export type ProfileLink = { type: ProfileLinkType; url: string }
/** Earned on the server. A STUDY badge's id is `study:<courseId>`. */
export type ProfileBadge = { id: string; kind: 'COMMUNITY' | 'CTF' | 'STUDY'; label: string }
export type CourseSummary = { courseId: string; chaptersDone: number; chapterTotal: number; practicesDone: number; completed: boolean }
export type MemberProfile = {
  studentId: string
  name: string
  generation: string | null
  /** The viewer's own profile. */
  mine: boolean
  headline: string
  bio: string
  interests: string[]
  links: ProfileLink[]
  color: string
  featuredBadges: string[]
  badges: ProfileBadge[]
  ctf: {
    solved: number
    byCategory: Record<string, number>
    /** `solvedAt` is the server's local time (KST) without a zone. */
    recent: Array<{ id: string; number: number; title: string; category: string; solvedAt: string }>
  }
  study: { chaptersDone: number; practicesDone: number; coursesCompleted: number; courses: CourseSummary[] }
}
export type ProfileUpdate = Pick<MemberProfile, 'headline' | 'bio' | 'interests' | 'links' | 'color' | 'featuredBadges'>
/** From the judge runner: practice solves only (battle and tournament solves stay private), `at` in epoch ms. */
export type MemberSolves = { solved: number[]; recent: Array<{ number: number; at: number }> }

export function getMemberProfile(studentId: string): Promise<MemberProfile> {
  return request(`/api/members/${encodeURIComponent(studentId)}/profile`)
}

export function updateMyProfile(profile: ProfileUpdate): Promise<MemberProfile> {
  return request('/api/members/me/profile', { method: 'PUT', body: JSON.stringify(profile) })
}

/** The judge runner's club endpoint (behind nginx's members-only auth check), not the backend. */
export function getMemberSolves(studentId: string, signal?: AbortSignal): Promise<MemberSolves> {
  return request('/study/api/club', { method: 'POST', body: JSON.stringify({ action: 'progress-member', studentId }), signal })
}
