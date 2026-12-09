import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { promisify } from 'node:util'
import { validateLimits } from '../runner/problem-limits.mjs'

// Limits are written into the bank only when a problem sets them. Regenerating must leave today's bank
// byte-for-byte unchanged, and any limit that is present must be inside the allowed ranges.
test('gen-numbered-judge: problems without limits leave runner/numbered-problems.json unchanged', async () => {
  const bank = new URL('../runner/numbered-problems.json', import.meta.url)
  const before = await readFile(bank, 'utf8')
  const { stdout } = await promisify(execFile)(process.execPath, ['--import', 'tsx', 'scripts/gen-numbered-judge.mjs'], { cwd: new URL('..', import.meta.url) })
  assert.match(stdout, /Numbered judge:/)
  assert.equal(await readFile(bank, 'utf8'), before)
  for (const problem of Object.values(JSON.parse(before))) validateLimits(problem)
})
