import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { generateInputs, loadRecipe } from '../runner/hidden-cases.mjs'
import { loadNumberedProblems } from '../runner/numbered-judge.mjs'
import { buildHiddenEntries, formatHiddenBank, hiddenBankPath, numberedBankPath, recipeDir, recipeNumbers, refsDirectory } from '../scripts/gen-hidden-cases.mjs'

const committed = JSON.parse(readFileSync(hiddenBankPath, 'utf8'))

// The reference solutions are server-only (docs/server-only-answers.md), so CI cannot recompute the expected-output
// fingerprints. This part needs no solution: the recipes are deterministic and must reproduce the committed input
// fingerprints, case counts, seeds, args and shapes. That is less than before the solutions left the repository.
test('runner/numbered-hidden.json matches the recipes (inputs, counts, shapes)', async () => {
  assert.equal(readFileSync(hiddenBankPath, 'utf8'), formatHiddenBank(committed), 'formatting')
  assert.deepEqual(Object.keys(committed).map(Number), recipeNumbers())
  for (const number of recipeNumbers()) {
    const recipe = await loadRecipe(recipeDir, number)
    const entries = committed[number]
    assert.deepEqual(entries.map(({ seed, args }) => ({ seed, args })), recipe.cases, `cases of ${number}`)
    generateInputs(recipe, recipe.cases, entries) // sizes and the SHA-256 of every generated input
    for (const entry of entries) assert.match(entry.sha256, /^[0-9a-f]{64}$/, `output fingerprint of ${number}`)
  }
})

// Full recomputation of the expected-output fingerprints: runs only where the reference solutions are given.
test('runner/numbered-hidden.json matches the reference solutions (needs COMS_REFS_DIR)', { skip: refsDirectory() ? false : 'COMS_REFS_DIR is not set; the reference solutions are server-only' }, async () => {
  const problems = loadNumberedProblems(numberedBankPath)
  for (const number of recipeNumbers()) assert.deepEqual(committed[number], await buildHiddenEntries(number, problems), `hidden cases of ${number}`)
})
