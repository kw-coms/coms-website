// Reward labels shared by the rewards page, the profile and the operator page. The art keys mirror
// MemberRewardService.BADGE_ART / BACKGROUND_ART: the server refuses any other.

export const RARITY_LABELS: Record<string, string> = { COMMON: '일반', RARE: '희귀', EPIC: '영웅', LEGENDARY: '전설' }
export const RARITIES = ['COMMON', 'RARE', 'EPIC', 'LEGENDARY'] as const

/** Art an operator can pick for a contest or event reward, the contest art first. */
export const BADGE_ART_KEYS = [
  'badge:contest:gold', 'badge:contest:silver', 'badge:contest:bronze', 'badge:contest:special',
  'badge:hackathon:participant', 'badge:hackathon:winner',
  'badge:ctf:bronze', 'badge:ctf:silver', 'badge:ctf:gold', 'badge:ctf:platinum', 'badge:ctf:diamond', 'badge:ctf:ruby',
  'badge:algo:bronze', 'badge:algo:silver', 'badge:algo:gold', 'badge:algo:platinum', 'badge:algo:diamond', 'badge:algo:ruby',
  'badge:algo-count:10', 'badge:algo-count:50', 'badge:algo-count:100', 'badge:algo-count:300',
  'badge:streak:7', 'badge:streak:30', 'badge:streak:100', 'badge:study:course', 'badge:study-count:3', 'badge:study-count:10',
  'badge:community:active', 'badge:community:excellent', 'badge:community:veteran', 'badge:attendance:10', 'badge:attendance:30',
] as const

export const BACKGROUND_ART_KEYS = [
  'bg:contest-gold', 'bg:contest-silver', 'bg:contest-bronze',
  'bg:plain', 'bg:grid', 'bg:dots', 'bg:circuit', 'bg:topo', 'bg:constellation', 'bg:aurora', 'bg:blueprint', 'bg:pixel',
  'bg:city-night', 'bg:sunrise', 'bg:nebula', 'bg:wave', 'bg:blossom', 'bg:snow', 'bg:desk-night',
  'bg:logo-blueprint', 'bg:logo-hologram-desk', 'bg:logo-monument-plaza', 'bg:logo-neon-clubroom', 'bg:logo-pattern-navy', 'bg:logo-rooftop-sign',
  'bg:mascot-a-whiteboard', 'bg:mascot-b-trophy', 'bg:mascot-c-library', 'bg:mascot-group-clubroom', 'bg:mascot-trio-rooftop',
  'bg:char-allnighter', 'bg:char-hardware-workbench', 'bg:char-senior-seminar',
  'bg:campus-plaza-cartoon', 'bg:campus-plaza-sunset', 'bg:campus-plaza-pixel', 'bg:campus-plaza-snow',
  'bg:campus-night', 'bg:campus-diorama', 'bg:campus-spring', 'bg:campus-mascots-lawn',
] as const

/** File stem under src/assets/rewards/badges for an art key (`badge:algo-count:10` is `algo-count-10`). */
export const badgeImageName = (artKey: string) => artKey.replace(/^badge:/, '').replace(':', '-')

/** File stem under src/assets/rewards/bg for an art key; bg:plain is drawn in CSS and has none. */
export const backgroundImageName = (artKey: string) => {
  const name = artKey.replace(/^bg:/, '')
  return name === 'plain' ? null : name === 'pixel' ? 'pixel-campus' : name
}

/** `2026-03-01T21:00:00` (server time, KST, no zone) as 2026. 3. 1. */
export function rewardDate(value: string | null) {
  const match = value && /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  return match ? `${Number(match[1])}. ${Number(match[2])}. ${Number(match[3])}.` : ''
}

/** How far along a locked reward is, 0..100, for the progress bar. */
export function progressPercent(progress: { current: number; target: number } | null) {
  if (!progress || progress.target <= 0) return 0
  return Math.max(0, Math.min(100, Math.floor((progress.current / progress.target) * 100)))
}

/** The student ids in whatever an operator pastes (commas, spaces, new lines), each once. */
export function parseStudentIds(text: string) {
  return [...new Set(text.split(/[\s,;]+/).filter(Boolean))]
}
