import { request, requestNoContent } from './apiClient'

/** OTHER is the first version's catch-all; the server saves it as WEBSITE. */
export type ProfileLinkType = 'GITHUB' | 'INSTAGRAM' | 'EMAIL' | 'TISTORY' | 'VELOG' | 'BLOG' | 'LINKEDIN' | 'YOUTUBE' | 'BOJ' | 'NOTION' | 'WEBSITE' | 'OTHER'
export type ProfileLink = { type: ProfileLinkType; url: string }
export type Rarity = 'COMMON' | 'RARE' | 'EPIC' | 'LEGENDARY'
/**
 * An unlocked badge. A course badge's id is `study:<courseId>`. `artKey` names the art to draw; `imageUrl`,
 * when set, is uploaded art that replaces it. The art fields are optional for profiles cached before v2.
 */
export type ProfileBadge = { id: string; kind: string; label: string; artKey?: string; rarity?: Rarity; imageUrl?: string | null }
export type ProfileAvatar = { small: string; large: string }
export type ProfileBackground = { id: string; artKey: string; imageUrl: string | null }
export type CourseSummary = { courseId: string; chaptersDone: number; chapterTotal: number; practicesDone: number; completed: boolean }
export type MemberProfile = {
  profileId: string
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
  /** Null when the member has no photo: the initials on their colour stand in. */
  avatar?: ProfileAvatar | null
  background?: ProfileBackground
}
/** featuredBadges left out keeps what the server has. */
export type ProfileUpdate = Pick<MemberProfile, 'headline' | 'bio' | 'interests' | 'links' | 'color'> & { featuredBadges?: string[] }
/** From the judge runner: practice solves only (battle and tournament solves stay private), `at` in epoch ms. */
export type MemberSolves = { solved: number[]; recent: Array<{ number: number; at: number }> }

/** One card of the members page: a member who wrote a line. */
export type MemberIntroduction = Pick<MemberProfile, 'profileId' | 'name' | 'generation' | 'headline' | 'interests' | 'color' | 'mine'>
  & { avatar: ProfileAvatar | null; background: ProfileBackground }

export function getIntroductions(): Promise<MemberIntroduction[]> {
  return request('/api/members/introductions')
}

export function getMemberProfile(profileId: string): Promise<MemberProfile> {
  return request(`/api/members/${encodeURIComponent(profileId)}/profile`)
}

/** An old address (/members/<student id>) asks for the profile id to move to; null when nobody has that id. */
export async function resolveProfileId(studentId: string): Promise<string | null> {
  try {
    const found: { profileId?: string } = await request(`/api/member-profile-ids/${encodeURIComponent(studentId)}`)
    return found.profileId ?? null
  } catch (error) {
    // Only "no such member" is an answer; a network error or a 500 must not read as one.
    if ((error as { status?: number } | null)?.status === 404) return null
    throw error
  }
}

export function updateMyProfile(profile: ProfileUpdate): Promise<MemberProfile> {
  return request('/api/members/me/profile', { method: 'PUT', body: JSON.stringify(profile) })
}

/**
 * The PUT replaces the whole profile, and another tab may have saved since the form was opened. So the profile is read
 * again right before it, and only what `edited` changed from `opened` (the form as it was opened) replaces that.
 */
export async function saveProfileEdits(profileId: string, opened: Partial<ProfileUpdate>, edited: Partial<ProfileUpdate>): Promise<MemberProfile> {
  const latest = await getMemberProfile(profileId)
  const changed = (key: keyof ProfileUpdate) => edited[key] !== undefined && JSON.stringify(edited[key]) !== JSON.stringify(opened[key])
  const pick = <Key extends 'headline' | 'bio' | 'interests' | 'links' | 'color'>(key: Key): MemberProfile[Key] =>
    changed(key) ? edited[key] as MemberProfile[Key] : latest[key]
  return updateMyProfile({
    headline: pick('headline'), bio: pick('bio'), interests: pick('interests'), links: pick('links'), color: pick('color'),
    featuredBadges: changed('featuredBadges') ? edited.featuredBadges : undefined, // left out: the server keeps its own
  })
}

export function uploadMyAvatar(file: Blob): Promise<ProfileAvatar> {
  const body = new FormData()
  body.append('file', file, 'avatar.jpg')
  return request('/api/members/me/avatar', { method: 'POST', body })
}

export function removeMyAvatar(): Promise<void> {
  return requestNoContent('/api/members/me/avatar', { method: 'DELETE' })
}

/**
 * One badge or background. `unlock`: FREE (everyone), AUTO (earned from activity, with `progress`) or GRANT
 * (handed out by operators; `source` is their reason). `unlockedAt` is the server's local time (KST) without a zone.
 */
export type Reward = {
  id: string
  type: 'BADGE' | 'BACKGROUND'
  kind: string
  name: string
  description: string
  rarity: Rarity
  artKey: string
  imageUrl: string | null
  unlock: 'FREE' | 'AUTO' | 'GRANT'
  unlocked: boolean
  unlockedAt: string | null
  source: string | null
  progress: { current: number; target: number } | null
}
export type MyRewards = { rewards: Reward[]; featuredBadges: string[]; background: string }

export function getMyRewards(): Promise<MyRewards> {
  return request('/api/members/me/rewards')
}

/** Only the fields sent change: the server keeps a left-out one as it is. */
export function equipRewards(equip: { featuredBadges?: string[]; background?: string }): Promise<MyRewards> {
  return request('/api/members/me/rewards/equip', { method: 'PUT', body: JSON.stringify(equip) })
}

export type CustomReward = {
  id: number
  rewardId: string
  type: 'BADGE' | 'BACKGROUND'
  name: string
  description: string
  rarity: Rarity
  artKey: string
  imageUrl: string | null
  holders: number
  createdAt: string
}
export type RewardGrant = { studentId: string; name: string; reason: string; grantedAt: string }
export type GrantResult = { granted: string[]; alreadyHeld: string[]; unknown: string[] }

export const adminRewardsApi = {
  list: (): Promise<CustomReward[]> => request('/api/admin/rewards'),
  create: (reward: Pick<CustomReward, 'type' | 'name' | 'description' | 'rarity' | 'artKey'>): Promise<CustomReward> =>
    request('/api/admin/rewards', { method: 'POST', body: JSON.stringify(reward) }),
  setImage: (id: number, file: File): Promise<CustomReward> => {
    const body = new FormData()
    body.append('file', file)
    return request(`/api/admin/rewards/${id}/image`, { method: 'POST', body })
  },
  remove: (id: number): Promise<void> => requestNoContent(`/api/admin/rewards/${id}`, { method: 'DELETE' }),
  grants: (id: number): Promise<RewardGrant[]> => request(`/api/admin/rewards/${id}/grants`),
  grant: (id: number, studentIds: string[], reason: string): Promise<GrantResult> =>
    request(`/api/admin/rewards/${id}/grants`, { method: 'POST', body: JSON.stringify({ studentIds, reason }) }),
  revoke: (id: number, studentId: string): Promise<void> =>
    requestNoContent(`/api/admin/rewards/${id}/grants/${encodeURIComponent(studentId)}`, { method: 'DELETE' }),
}

/** The backend asks the judge runner and answers with its numbers; the page only knows the profile id. */
export async function getMemberSolves(profileId: string, signal?: AbortSignal): Promise<MemberSolves> {
  const body: unknown = await request(`/api/members/${encodeURIComponent(profileId)}/algorithm-solves`, { signal })
  // A malformed answer (once {"array":false,...} from the server) fails this section only, never the whole page.
  if (!isMemberSolves(body)) throw new Error('풀이 기록 형식이 올바르지 않습니다.')
  return body
}

function isMemberSolves(body: unknown): body is MemberSolves {
  const value = body as Partial<MemberSolves> | null
  return Boolean(value) && Array.isArray(value?.solved) && value.solved.every(Number.isInteger)
    && Array.isArray(value.recent) && value.recent.every((entry) => Number.isInteger(entry?.number) && Number.isFinite(new Date(entry?.at).getTime()))
}
