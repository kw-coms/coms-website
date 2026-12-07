import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { loadNumberedProblems } from '../runner/numbered-judge.mjs'
import { buildHiddenEntries, formatHiddenBank, hiddenBankPath, numberedBankPath, recipeNumbers } from '../scripts/gen-hidden-cases.mjs'

// Re-runs every reference solution (python3) on the visible cases and the regenerated hidden inputs.
test('runner/numbered-hidden.json matches the recipes and reference solutions (run scripts/gen-hidden-cases.mjs)', async () => {
  const text = readFileSync(hiddenBankPath, 'utf8')
  const committed = JSON.parse(text)
  assert.equal(text, formatHiddenBank(committed), 'formatting')
  assert.deepEqual(Object.keys(committed).map(Number), recipeNumbers())
  const problems = loadNumberedProblems(numberedBankPath)
  for (const number of recipeNumbers()) assert.deepEqual(committed[number], await buildHiddenEntries(number, problems), `hidden cases of ${number}`)
})
