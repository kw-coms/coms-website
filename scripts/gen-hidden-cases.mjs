#!/usr/bin/env node
// Usage: COMS_REFS_DIR=<dir> node scripts/gen-hidden-cases.mjs [--refs <dir>] [number ...]
// Writes runner/numbered-hidden.json from runner/case-gens: every <number>.mjs recipe, or only the given numbers
// (the other entries are kept). The reference solutions are not in the repository: they live in the server-only
// directory (docs/server-only-answers.md, case-gens-ref/) and are given with --refs or COMS_REFS_DIR.
// For each problem the reference solution <number>.ref.py first has to reproduce
// every visible case of runner/numbered-problems.json, or the script stops. It then runs on each generated input
// with CHECK_LIMITS=1, where it asserts the statement's constraints, and its normalized output becomes the
// fingerprint. tests/judgeHidden.test.mjs fails when the committed bank is stale. See docs/judge-hidden-cases.md.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { buildNumberedCode, loadNumberedProblems, matchesOutput, normalizeOutput } from '../runner/numbered-judge.mjs'
import { HIDDEN_EXPECTED_BYTES, generateInputs, loadRecipe } from '../runner/hidden-cases.mjs'

export const recipeDir = fileURLToPath(new URL('../runner/case-gens/', import.meta.url))
export const hiddenBankPath = fileURLToPath(new URL('../runner/numbered-hidden.json', import.meta.url))
export const numberedBankPath = fileURLToPath(new URL('../runner/numbered-problems.json', import.meta.url))
/** Where the <number>.ref.py files are; they are never committed. */
export const refsDirectory = (argument) => argument ?? process.env.COMS_REFS_DIR
const sha256 = (text) => createHash('sha256').update(text).digest('hex')

export const recipeNumbers = () => readdirSync(recipeDir)
  .filter((name) => /^[1-9]\d*\.mjs$/.test(name)).map((name) => Number(name.slice(0, -4))).sort((a, b) => a - b)

function runReference(number, program, stdin, env = {}) {
  const result = spawnSync('python3', ['-I', '-c', program], {
    input: stdin, encoding: 'utf8', env: { PATH: process.env.PATH, ...env }, timeout: 120_000, maxBuffer: 64 * 1024 * 1024,
  })
  if (result.error || result.status !== 0) {
    throw new Error(`${number}: reference solution failed (${result.error?.message ?? `exit ${result.status}`})\n${result.stderr?.slice(-2000) ?? ''}`)
  }
  return result.stdout
}

/** The bank entries of one problem, after its reference solution reproduced every visible case. */
export async function buildHiddenEntries(number, problems = loadNumberedProblems(numberedBankPath), refsDir = refsDirectory()) {
  if (!refsDir) throw new Error('The reference solutions are not in the repository. Give their directory with --refs <dir> or COMS_REFS_DIR (server-only copy: case-gens-ref/, see docs/server-only-answers.md).')
  if (!existsSync(`${refsDir}/${number}.ref.py`)) throw new Error(`${number}: no reference solution ${refsDir}/${number}.ref.py`)
  const problem = problems[number]
  if (!problem) throw new Error(`${number}: no such numbered problem`)
  if (problem.compare !== undefined && typeof problem.compare !== 'string') throw new Error(`${number}: float comparison has no fingerprint; leave it without hidden cases`)
  if (problem.harness && !problem.harness.python) throw new Error(`${number}: function problem without a Python harness`)
  const recipe = await loadRecipe(recipeDir, number)
  const program = buildNumberedCode(problem, 'python', readFileSync(`${refsDir}/${number}.ref.py`, 'utf8'))
  problem.cases.forEach(({ stdin, expected }, index) => {
    const actual = runReference(number, program, stdin)
    if (!matchesOutput(actual, expected, problem.compare)) {
      throw new Error(`${number}: reference solution fails visible case ${index + 1}\nexpected: ${expected.slice(0, 200)}\nactual: ${actual.slice(0, 200)}`)
    }
  })
  const inputs = generateInputs(recipe, recipe.cases)
  if (generateInputs(recipe, recipe.cases).some((input, index) => input !== inputs[index])) throw new Error(`${number}: generate is not deterministic`)
  return recipe.cases.map(({ seed, args }, index) => {
    const expected = normalizeOutput(runReference(number, program, inputs[index], { CHECK_LIMITS: '1' }), problem.compare)
    const bytes = Buffer.byteLength(expected)
    if (bytes > HIDDEN_EXPECTED_BYTES) throw new Error(`${number}: hidden case ${index + 1} output is ${bytes} bytes`)
    return { seed, args, input: sha256(inputs[index]), sha256: sha256(expected), bytes }
  })
}

export const formatHiddenBank = (bank) =>
  '{\n' + Object.entries(bank).map(([number, entries]) => `  "${number}": ${JSON.stringify(entries)}`).join(',\n') + '\n}\n'

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const numbers = recipeNumbers()
  const args = process.argv.slice(2)
  const flag = args.indexOf('--refs')
  const refsDir = refsDirectory(flag >= 0 ? args.splice(flag, 2)[1] : undefined)
  const only = args.map(Number)
  for (const number of only) if (!numbers.includes(number)) throw new Error(`No recipe runner/case-gens/${number}.mjs`)
  const previous = existsSync(hiddenBankPath) ? JSON.parse(readFileSync(hiddenBankPath, 'utf8')) : {}
  const problems = loadNumberedProblems(numberedBankPath)
  const bank = {}
  for (const number of numbers) {
    if (only.length && !only.includes(number) && previous[number]) { bank[number] = previous[number]; continue }
    bank[number] = await buildHiddenEntries(number, problems, refsDir)
    console.log(`${number}: ${bank[number].length} hidden cases`)
  }
  writeFileSync(hiddenBankPath, formatHiddenBank(bank))
}
