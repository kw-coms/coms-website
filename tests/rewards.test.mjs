import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'

import { backgroundImageName, BACKGROUND_ART_KEYS, badgeImageName, BADGE_ART_KEYS, parseStudentIds, progressPercent, RARITY_LABELS, rewardDate } from '../src/features/rewards/rewards.ts'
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

// Every catalog badge and background (bg:plain is CSS) has an image file, so none falls back to the placeholder.
const asset = (dir, name) => new URL(`../src/assets/rewards/${dir}/${name}.webp`, import.meta.url)
for (const key of BADGE_ART_KEYS) assert.ok(existsSync(asset('badges', badgeImageName(key))), `no badge image for ${key}`)
for (const key of BACKGROUND_ART_KEYS) {
  const name = backgroundImageName(key)
  if (key === 'bg:plain') assert.equal(name, null)
  else assert.ok(existsSync(asset('bg', name)), `no background image for ${key}`)
}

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
