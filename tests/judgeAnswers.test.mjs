import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { answerSourceExercises } from '../scripts/exercise-answers.mjs'

// answers.json is server-only (docs/server-only-answers.md), so CI cannot compare it with anything. These checks
// need no answer text: the committed problem sources must hold none (see also tests/serverOnlyAnswers.test.mjs).
test('the problem sources keep the answer language keys but no answer text', async () => {
  const exercises = await answerSourceExercises()
  assert.ok(exercises.length >= 100)
  const withAnswer = exercises.filter((exercise) => Object.keys(exercise.solution ?? {}).length > 0)
  assert.ok(withAnswer.length >= 100, 'the page needs the solution keys to offer 답 보기')
  for (const exercise of exercises) {
    assert.equal(exercise.explain ?? '', '', `${exercise.id}: explain text is server-only`)
    for (const [lang, code] of Object.entries(exercise.solution ?? {})) assert.equal(code, '', `${exercise.id}/${lang}: solution text is server-only`)
  }
})

// Needs COMS_ANSWERS_DIR: the server's answers.json must cover exactly the exercises that show 답 보기.
test('the server answers.json matches the problem sources (needs COMS_ANSWERS_DIR)',
  { skip: process.env.COMS_ANSWERS_DIR ? false : 'COMS_ANSWERS_DIR is not set; the answers file is server-only' }, async () => {
    const { version, answers } = JSON.parse(readFileSync(join(process.env.COMS_ANSWERS_DIR, 'answers.json'), 'utf8'))
    assert.equal(version, 1)
    const sources = new Map((await answerSourceExercises()).filter((e) => Object.keys(e.solution ?? {}).length).map((e) => [e.id, Object.keys(e.solution)]))
    assert.deepEqual(Object.keys(answers).sort(), [...sources.keys()].sort())
    // A source key may stay for an empty part (a web exercise without JavaScript); the server file drops empty parts.
    for (const [id, entry] of Object.entries(answers)) for (const lang of Object.keys(entry.solution)) assert.ok(sources.get(id).includes(lang), `${id}/${lang}`)
  })
