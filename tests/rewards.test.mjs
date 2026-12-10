import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'

import { backgroundArtUrl, backgroundImageName, BACKGROUND_ART_KEYS, badgeImageName, BADGE_ART_KEYS, parseStudentIds, progressPercent, RARITY_LABELS, rewardDate, TINTS, FOCAL, DEFAULT_FOCAL } from '../src/features/rewards/rewards.ts'
import { documentTitleFor } from '../src/routes/pageTitles.ts'
import { adminTabsForRole, PERMISSIONS, TAB_PERMISSIONS } from '../src/utils/roleAccess.ts'

// Every rarity has a word, so a locked or rare reward is never told apart by colour alone.
assert.deepEqual(Object.keys(RARITY_LABELS), ['COMMON', 'RARE', 'EPIC', 'LEGENDARY'])

// The art an operator can pick is what the server accepts: contest art first, no duplicates.
assert.equal(BADGE_ART_KEYS[0], 'badge:contest:gold')
assert.equal(new Set(BADGE_ART_KEYS).size, BADGE_ART_KEYS.length)
assert.ok(BADGE_ART_KEYS.every((key) => key.startsWith('badge:')))
assert.equal(BACKGROUND_ART_KEYS.length, 41)
assert.equal(new Set(BACKGROUND_ART_KEYS).size, BACKGROUND_ART_KEYS.length)
assert.ok(BACKGROUND_ART_KEYS.every((key) => key.startsWith('bg:')))

// The server accepts exactly the art the picker offers (MemberRewardService.BADGE_ART / BACKGROUND_ART).
const service = readFileSync(new URL('../backend/src/main/java/com/coms/backend/service/MemberRewardService.java', import.meta.url), 'utf8')
const serverArt = (name) => [...service.match(new RegExp(`${name} = Set\\.of\\(([^;]*)\\);`))[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]).sort()
assert.deepEqual(serverArt('BADGE_ART'), [...BADGE_ART_KEYS].sort())
assert.deepEqual(serverArt('BACKGROUND_ART'), [...BACKGROUND_ART_KEYS].sort())

// Every catalog badge has an image file in the repo, so none falls back to the placeholder.
for (const key of BADGE_ART_KEYS) assert.ok(existsSync(new URL(`../src/assets/rewards/badges/${badgeImageName(key)}.webp`, import.meta.url)), `no badge image for ${key}`)

// (명세 변경) Background art is no longer in the repo: nginx serves it from the server at /reward-art/bg/<name>.webp for
// members. Every key but bg:plain (drawn in CSS) maps to a file stem, and the component builds exactly those URLs.
assert.equal(backgroundImageName('bg:plain'), null)
for (const key of BACKGROUND_ART_KEYS.filter((k) => k !== 'bg:plain')) {
  const name = backgroundImageName(key)
  assert.match(name, /^[a-z0-9-]+$/, `no file stem for ${key}`)
  assert.equal(backgroundArtUrl(key), `/reward-art/bg/${name}.webp`)
}
assert.equal(backgroundArtUrl('bg:plain'), null)
// Every catalog background has its own gradient, shown whenever the picture is missing or refused.
for (const key of BACKGROUND_ART_KEYS) assert.ok(TINTS[key], `no tint for ${key}`)
assert.ok(!existsSync(new URL('../src/assets/rewards/bg', import.meta.url)), 'background art must not be committed to the repo')

// Server dates are KST without a zone; the date is read from the text, not shifted by the browser's zone.
assert.equal(rewardDate('2026-03-01T21:00:00'), '2026. 3. 1.')
assert.equal(rewardDate('2026-12-31T23:59:59'), '2026. 12. 31.')
assert.equal(rewardDate(null), '')

assert.equal(progressPercent({ current: 3, target: 10 }), 30)
assert.equal(progressPercent({ current: 12, target: 10 }), 100)
assert.equal(progressPercent({ current: 0, target: 0 }), 0)
assert.equal(progressPercent(null), 0)

// Pasted student ids: commas, spaces and new lines, each once.
assert.deepEqual(parseStudentIds('2023000001, 2023000002\n2023000001\t G2020-12 ;'), ['2023000001', '2023000002', 'G2020-12'])
assert.deepEqual(parseStudentIds('  '), [])

// The page and the operator tab: titled, and open to whoever manages activities.
assert.equal(documentTitleFor('/rewards'), "보상 | KW COM's")
assert.equal(TAB_PERMISSIONS.rewards, PERMISSIONS.activityWrite)
const rewardsTab = [{ id: 'rewards' }]
assert.deepEqual(adminTabsForRole('USER', [PERMISSIONS.activityWrite], rewardsTab), rewardsTab)
assert.deepEqual(adminTabsForRole('USER', [], rewardsTab), [])

// Every picture has a focal point (percent of the art, used as its object-position) so a narrow crop never loses the subject;
// bg:plain is drawn in CSS and has none, and nothing is listed that the catalog does not have.
for (const key of BACKGROUND_ART_KEYS.filter((key) => key !== 'bg:plain')) {
  const point = FOCAL[key]
  assert.ok(point, `no focal point for ${key}`)
  assert.ok(point.every((value) => Number.isFinite(value) && value >= 0 && value <= 100), `focal point of ${key} is outside 0-100`)
}
assert.equal(FOCAL['bg:plain'], undefined)
assert.deepEqual(Object.keys(FOCAL).filter((key) => !BACKGROUND_ART_KEYS.includes(key)), [])
assert.ok(DEFAULT_FOCAL.every((value) => value >= 0 && value <= 100))
