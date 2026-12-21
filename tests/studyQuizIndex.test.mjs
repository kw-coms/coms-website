import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { QUIZ_INDEX_PATH, renderQuizIndex } from '../scripts/gen-quiz-index.mjs'

// The /study hub reads this file instead of the 330 kB question bank. A changed question list must be followed by
// `node --import tsx scripts/gen-quiz-index.mjs`.
assert.equal(readFileSync(QUIZ_INDEX_PATH, 'utf8'), renderQuizIndex(), 'quizIndex.ts is stale: run node --import tsx scripts/gen-quiz-index.mjs')

// The hub path must not import the question bank.
const source = readFileSync(new URL('../src/pages/study/unitModel.ts', import.meta.url), 'utf8')
assert.doesNotMatch(source, /practice\/bank'/, 'unitModel.ts imports the question bank')
console.log('study quiz index ok')
