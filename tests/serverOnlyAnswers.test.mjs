import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'

// docs/server-only-answers.md: the repository is public, so answer material lives on the server only.
// These guards fail when it is committed again by accident.
const root = new URL('../', import.meta.url)

test('no CTF challenge file carries an answerDigest', () => {
  const directory = new URL('backend/src/main/resources/ctf/', root)
  const files = readdirSync(directory).filter((name) => name.endsWith('.json'))
  assert.ok(files.length > 0)
  for (const name of files) assert.ok(!/"answerDigest"/.test(readFileSync(new URL(name, directory), 'utf8')), `${name} has an answerDigest`)
})

test('the judge reference answers are not in the repository', () => {
  assert.equal(existsSync(new URL('runner/answers.json', root)), false, 'runner/answers.json must stay server-only')
})

test('no hidden-case reference solution is in the repository', () => {
  const refs = readdirSync(new URL('runner/case-gens/', root)).filter((name) => name.includes('.ref.'))
  assert.deepEqual(refs, [])
})

test('docker-compose mounts the server-only answers read-only in backend and the study runner', () => {
  const mounts = readFileSync(new URL('docker-compose.yml', root), 'utf8').match(/^\s+- \$\{COMS_ANSWERS_DIR:-\.\/secrets\/answers\}:\/server-answers:ro$/gm) ?? []
  assert.equal(mounts.length, 2)
})
