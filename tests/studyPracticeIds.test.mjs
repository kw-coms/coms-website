import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PRACTICE_IDS_PATH, renderPracticeIds } from '../scripts/gen-study-practice-ids.mjs'

assert.equal(readFileSync(PRACTICE_IDS_PATH, 'utf8'), renderPracticeIds(),
  'study-practice-ids.txt is stale: run node --import tsx scripts/gen-study-practice-ids.mjs')
