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

/** File stem under /reward-art/bg (the server's coms-reward-art/bg) for an art key; bg:plain is drawn in CSS and has none. */
export const backgroundImageName = (artKey: string) => {
  const name = artKey.replace(/^bg:/, '')
  return name === 'plain' ? null : name === 'pixel' ? 'pixel-campus' : name
}

/** Where nginx serves the art: members only, from the server (not the repo). A guest or a missing file just 404/401s. */
export const backgroundArtUrl = (artKey: string) => {
  const name = backgroundImageName(artKey)
  return name ? `/reward-art/bg/${name}.webp` : null
}

/** The gradient under (or instead of) the picture, one per catalog background. */
export const TINTS: Record<string, [string, string]> = {
  'bg:plain': ['#e2e8f0', '#cbd5e1'], 'bg:grid': ['#dbeafe', '#bfdbfe'], 'bg:dots': ['#e0e7ff', '#c7d2fe'],
  'bg:circuit': ['#064e3b', '#065f46'], 'bg:topo': ['#78350f', '#92400e'], 'bg:constellation': ['#1e1b4b', '#312e81'],
  'bg:aurora': ['#134e4a', '#4c1d95'], 'bg:blueprint': ['#1e3a8a', '#1d4ed8'], 'bg:pixel': ['#831843', '#9d174d'],
  'bg:contest-gold': ['#a16207', '#ca8a04'], 'bg:contest-silver': ['#475569', '#94a3b8'], 'bg:contest-bronze': ['#7c2d12', '#c2410c'],
  'bg:city-night': ['#1e1b4b', '#334155'], 'bg:sunrise': ['#fb923c', '#fbbf24'], 'bg:nebula': ['#4c1d95', '#1e3a8a'],
  'bg:wave': ['#0e7490', '#0284c7'], 'bg:blossom': ['#fbcfe8', '#f9a8d4'], 'bg:snow': ['#e0f2fe', '#bae6fd'],
  'bg:desk-night': ['#1e293b', '#312e81'],
  'bg:logo-blueprint': ['#1e3a8a', '#1d4ed8'], 'bg:logo-hologram-desk': ['#0f766e', '#0e7490'], 'bg:logo-monument-plaza': ['#64748b', '#94a3b8'],
  'bg:logo-neon-clubroom': ['#581c87', '#be185d'], 'bg:logo-pattern-navy': ['#172554', '#1e3a8a'], 'bg:logo-rooftop-sign': ['#7c2d12', '#be123c'],
  'bg:mascot-a-whiteboard': ['#e2e8f0', '#bfdbfe'], 'bg:mascot-b-trophy': ['#a16207', '#ca8a04'], 'bg:mascot-c-library': ['#78350f', '#a16207'],
  'bg:mascot-group-clubroom': ['#475569', '#64748b'], 'bg:mascot-trio-rooftop': ['#1e3a8a', '#7c2d12'],
  'bg:char-allnighter': ['#1e293b', '#3730a3'], 'bg:char-hardware-workbench': ['#14532d', '#166534'], 'bg:char-senior-seminar': ['#334155', '#475569'],
  'bg:campus-plaza-cartoon': ['#bbf7d0', '#86efac'], 'bg:campus-plaza-sunset': ['#c2410c', '#be123c'], 'bg:campus-plaza-pixel': ['#6d28d9', '#be185d'],
  'bg:campus-plaza-snow': ['#e0f2fe', '#cbd5e1'], 'bg:campus-night': ['#0f172a', '#1e3a8a'], 'bg:campus-diorama': ['#0e7490', '#15803d'],
  'bg:campus-spring': ['#fbcfe8', '#bbf7d0'], 'bg:campus-mascots-lawn': ['#15803d', '#4ade80'],
}

/**
 * Where the subject of each picture sits, as [x, y] in percent of the 1200x400 art, used as its object-position so a
 * narrower box (the profile cover, a thumbnail) crops around the subject: faces, the group, the logo, the trophy or the
 * building. Abstract scenes use their visual centre. bg:plain has no picture and no entry.
 * Located by eye on every file; a group wider than a thumbnail (mascot-trio-rooftop, mascot-group-clubroom,
 * campus-mascots-lawn) shows two faces and part of the third in a 64px thumbnail, the profile cover shows all of them.
 */
export const FOCAL: Record<string, [number, number]> = {
  'bg:contest-gold': [80, 45], 'bg:contest-silver': [79, 45], 'bg:contest-bronze': [78, 72],
  'bg:grid': [87, 50], 'bg:dots': [85, 45], 'bg:circuit': [65, 60], 'bg:topo': [65, 40], 'bg:constellation': [70, 45],
  'bg:aurora': [60, 40], 'bg:blueprint': [85, 45], 'bg:pixel': [75, 45], 'bg:city-night': [80, 60], 'bg:sunrise': [75, 55],
  'bg:nebula': [65, 45], 'bg:wave': [70, 60], 'bg:blossom': [75, 40], 'bg:snow': [65, 50], 'bg:desk-night': [62, 55],
  'bg:logo-blueprint': [70, 45], 'bg:logo-hologram-desk': [74, 45], 'bg:logo-monument-plaza': [77, 48],
  'bg:logo-neon-clubroom': [76, 47], 'bg:logo-pattern-navy': [50, 50], 'bg:logo-rooftop-sign': [75, 50],
  'bg:mascot-a-whiteboard': [88, 18], 'bg:mascot-b-trophy': [62, 42], 'bg:mascot-c-library': [70, 30],
  'bg:mascot-group-clubroom': [78, 14], 'bg:mascot-trio-rooftop': [80, 28],
  'bg:char-allnighter': [68, 38], 'bg:char-hardware-workbench': [62, 45], 'bg:char-senior-seminar': [60, 40],
  'bg:campus-plaza-cartoon': [60, 55], 'bg:campus-plaza-sunset': [65, 45], 'bg:campus-plaza-pixel': [60, 55],
  'bg:campus-plaza-snow': [60, 40], 'bg:campus-night': [75, 55], 'bg:campus-diorama': [80, 48],
  'bg:campus-spring': [60, 50], 'bg:campus-mascots-lawn': [62, 50],
}

/** An operator-uploaded picture has no entry: centre, a little above the middle. A per-upload focal point would need a backend field. */
export const DEFAULT_FOCAL: [number, number] = [50, 40]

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
