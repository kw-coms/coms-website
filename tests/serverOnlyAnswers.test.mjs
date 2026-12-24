import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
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

test('the committed problem sources hold no solution or explanation text', async () => {
  const { answerSourceExercises } = await import('../scripts/exercise-answers.mjs')
  const found = []
  for (const exercise of await answerSourceExercises()) {
    if (exercise.explain) found.push(`${exercise.id}: explain`)
    for (const [lang, code] of Object.entries(exercise.solution ?? {})) if (code) found.push(`${exercise.id}: solution.${lang}`)
  }
  assert.deepEqual(found, [])
})

test('no hidden-case reference solution is in the repository', () => {
  const refs = readdirSync(new URL('runner/case-gens/', root)).filter((name) => name.includes('.ref.'))
  assert.deepEqual(refs, [])
})

test('docker-compose gives each container only the one answers file it needs, read-only', () => {
  const compose = readFileSync(new URL('docker-compose.yml', root), 'utf8')
  const mounts = compose.match(/^\s+- \$\{COMS_ANSWERS_DIR:-\.\/secrets\/answers\}.*$/gm) ?? []
  assert.deepEqual(mounts.map((line) => line.trim()), [
    '- ${COMS_ANSWERS_DIR:-./secrets/answers}/ctf-digests.json:/server-answers/ctf-digests.json:ro',
    '- ${COMS_ANSWERS_DIR:-./secrets/answers}/ctf-lab-key:/server-answers/ctf-lab-key:ro',
    '- ${COMS_ANSWERS_DIR:-./secrets/answers}/answers.json:/server-answers/answers.json:ro',
  ])
  // The backend (before the runner's block) gets the CTF digests and the lab flag key; the runner gets only answers.json.
  const runner = compose.indexOf('coms-study-runner:\n')
  assert.ok(compose.indexOf(mounts[0]) < runner && compose.indexOf(mounts[1]) < runner && compose.indexOf(mounts[2]) > runner)
})

const tracked = execFileSync('git', ['ls-files', 'runner'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean)

test('no tracked reference solution or answers.json anywhere under runner/', () => {
  assert.deepEqual(tracked.filter((file) => file.startsWith('runner/') && /(^|\/)[^/]*\.ref\.[^/]*$/.test(file)), [])
  // Test fixtures that may be named answers.json (none today); add them here explicitly.
  const fixtures = new Set([])
  assert.deepEqual(tracked.filter((file) => file.startsWith('runner/') && /(^|\/)answers\.json$/.test(file) && !fixtures.has(file)), [])
})

test('no 64-hex digest value in the CTF challenge files, whatever its key', () => {
  // Puzzle data, not an answer: the hash to crack in crypto-more.json's target.sha256 artifact.
  const puzzleHashes = new Set(['adb7be0ffc1c28728423b4cd8fe7d914a9f28ec738bd651def84458685bfd24e'])
  const found = []
  const walk = (value, key, file) => {
    if (typeof value === 'string' && /^[0-9a-f]{64}$/i.test(value) && key !== 'sha256' && !puzzleHashes.has(value)) found.push(`${file}:${key}`) // sha256 = attachment file hashes
    else if (Array.isArray(value)) value.forEach((item) => walk(item, key, file))
    else if (value && typeof value === 'object') Object.entries(value).forEach(([k, v]) => walk(v, k, file))
  }
  const directory = new URL('backend/src/main/resources/ctf/', root)
  const files = readdirSync(directory, { recursive: true }).filter((name) => name.endsWith('.json'))
  assert.ok(files.length > 0)
  for (const file of files) walk(JSON.parse(readFileSync(new URL(file, directory), 'utf8')), '', file)
  assert.deepEqual(found, [])
})
