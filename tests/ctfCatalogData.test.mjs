import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'

const directory = new URL('../backend/src/main/resources/ctf/', import.meta.url)
const sections = ['app', 'crypto', 'forensics', 'logs', 'network', 'web']
const starterLevels = { BEGINNER: 3, INTERMEDIATE: 3, ADVANCED: 2 }
const expandedLevels = { BEGINNER: 5, INTERMEDIATE: 6, ADVANCED: 5 }
// Technique packs: each challenge needs a real analysis step (decode, reassemble, correlate), not a row filter.
const techniqueLevels = { BEGINNER: 2, INTERMEDIATE: 3, ADVANCED: 3 }
const packs = [
  { section: 'logs', file: 'logs-studio.json', expected: { BEGINNER: 2, INTERMEDIATE: 2, ADVANCED: 2 } },
  ...['app', 'network'].map(section => ({
    section, file: `${section}-detail.json`, expected: { BEGINNER: 8, INTERMEDIATE: 10, ADVANCED: 7 },
  })),
  ...['logs', 'misc', 'forensics'].map(section => ({
    section, file: `${section}-wave.json`, expected: { BEGINNER: section === 'logs' ? 12 : 11, INTERMEDIATE: 11, ADVANCED: 11 },
  })),
  ...sections.flatMap((section) => [
  { section, file: `${section}.json`, expected: starterLevels },
  { section, file: `${section}-more.json`, expected: expandedLevels },
]), { section: 'misc', file: 'misc.json', expected: expandedLevels },
  ...[...sections, 'misc'].map((section) => ({ section, file: `${section}-tech.json`, expected: techniqueLevels })),
  // Reversing and steganography started as their own categories with one balanced pack each.
  ...['reversing', 'stego'].map((section) => ({ section, file: `${section}.json`, expected: { BEGINNER: 4, INTERMEDIATE: 4, ADVANCED: 4 } })),
  ...['reversing', 'stego'].map(section => ({
    section, file: `${section}-advanced.json`, expected: { BEGINNER: 6, INTERMEDIATE: 10, ADVANCED: 9 },
  })),
  // Live labs (docs/ctf-live-labs.md): graded by the lab's per-instance flag (CtfLabCatalog), so their statements ship no answer.
  { section: 'web', file: 'web-labs.json', expected: { BEGINNER: 7, INTERMEDIATE: 6, ADVANCED: 2 } },
  { section: 'crypto', file: 'crypto-labs.json', expected: { BEGINNER: 0, INTERMEDIATE: 1, ADVANCED: 2 } }]

// The challenges the live labs grade (CtfLabCatalog), read from the Java source so this list cannot drift from the server's.
const labChallenges = new Set([...readFileSync(new URL('../backend/src/main/java/com/coms/backend/service/CtfLabCatalog.java', import.meta.url), 'utf8')
  .matchAll(/new Lab\("[a-z0-9-]+", "([a-z0-9-]+)"\)/g)].map((match) => match[1]))
const hasMaterial = ({ id, artifacts = [], attachments = [] }) => artifacts.length > 0 || attachments.length > 0 || labChallenges.has(id)
// Every listed download is checked byte for byte against ctf/files/<id>/<name>, whichever pack lists it.
function checkAttachments({ id, attachments = [] }) {
  const names = new Set()
  for (const { name, size, sha256 } of attachments) {
    assert.match(name, /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/)
    assert.equal(names.has(name), false, `${id}/${name} listed twice`)
    names.add(name)
    assert.ok(size > 0 && size <= 5 * 1024 * 1024, `${id}/${name}`)
    const bytes = readFileSync(new URL(`files/${id}/${name}`, directory))
    assert.equal(bytes.length, size, `${id}/${name}`)
    assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256, `${id}/${name}`)
  }
}

test('only a live-lab challenge may ship without text or file material', () => {
  assert.equal(labChallenges.size, 18)
  const labPack = ['web-labs.json', 'crypto-labs.json'].flatMap((file) => JSON.parse(readFileSync(new URL(file, directory), 'utf8')))
  assert.deepEqual(new Set(labPack.map((item) => item.id)), labChallenges, 'web-labs.json and crypto-labs.json hold exactly the lab challenges')
  assert.equal(hasMaterial({ id: 'web-search-output', artifacts: [] }), true)
  assert.equal(hasMaterial({ id: 'web-not-a-lab', artifacts: [], attachments: [] }), false)
  assert.equal(hasMaterial({ id: 'web-not-a-lab' }), false)
  assert.equal(hasMaterial({ id: 'web-not-a-lab', attachments: [{ name: 'a.bin' }] }), true)
})

test('the CTF categories preserve the first packs and add unique challenges without committed answers', () => {
  assert.deepEqual(readdirSync(directory).filter((file) => file.endsWith('.json')).sort(), [...packs.map((pack) => pack.file), 'attachments.json'].sort())
  const ids = new Set()
  const titles = new Set()

  for (const { section, file, expected } of packs) {
    const exercises = JSON.parse(readFileSync(new URL(file, directory), 'utf8'))
    assert.equal(exercises.length, Object.values(expected).reduce((sum, count) => sum + count, 0), file)
    const levels = { BEGINNER: 0, INTERMEDIATE: 0, ADVANCED: 0 }
    for (const exercise of exercises) {
      const { id, title, category, difficulty, briefing, summary, hint, flagFormat, artifacts } = exercise
      assert.match(id, new RegExp(`^${section}-[a-z0-9-]+$`))
      assert.equal(ids.has(id), false)
      assert.equal(titles.has(title), false)
      assert.equal(Object.hasOwn(exercise, 'answer'), false)
      ids.add(id)
      titles.add(title)
      assert.equal(category.toLowerCase(), section)
      assert.ok(Object.hasOwn(levels, difficulty), `${id} has an unknown difficulty`)
      levels[difficulty] += 1
      assert.equal(Object.hasOwn(exercise, 'answerDigest'), false, `${id}: digests live only on the server`)
      for (const text of [title, briefing, summary, hint, flagFormat]) assert.ok(text?.trim(), id)
      // Material is inline text or a downloadable file; only a challenge a live lab grades has neither: its material is the running lab.
      assert.ok(hasMaterial(exercise), id)
      const filenames = new Set()
      for (const { name, content } of artifacts) {
        assert.match(name, /^[a-zA-Z0-9_-]+\.[a-zA-Z0-9.]+$/)
        assert.equal(filenames.has(name), false)
        assert.ok(content?.trim(), `${id}/${name}`)
        filenames.add(name)
      }
      checkAttachments(exercise)
    }
    assert.deepEqual(levels, expected, file)
  }
  // Challenges that ship downloadable files: statements carry no artifact text, and every listed file is checked byte for byte.
  const withFiles = JSON.parse(readFileSync(new URL('attachments.json', directory), 'utf8'))
  assert.equal(withFiles.length, 4)
  for (const exercise of withFiles) {
    const { id, title, category, attachments } = exercise
    assert.ok(id.startsWith(`${category.toLowerCase()}-`) && /^[a-z0-9-]+$/.test(id), id)
    assert.equal(ids.has(id) || titles.has(title), false, id)
    ids.add(id); titles.add(title)
    assert.equal(Object.hasOwn(exercise, 'answerDigest'), false, `${id}: digests live only on the server`)
    assert.ok(attachments.length > 0, id)
    checkAttachments(exercise)
  }
  assert.equal(ids.size, 468)
})

test('CTF and course progress keep distinct OpenAPI response schemas', () => {
  const document = JSON.parse(readFileSync(new URL('../backend/openapi.json', import.meta.url), 'utf8'))
  const properties = (path) => {
    const ref = Object.values(document.paths[path].get.responses['200'].content)[0].schema.$ref
    return Object.keys(document.components.schemas[ref.split('/').at(-1)].properties).sort()
  }
  assert.deepEqual(properties('/api/ctf/progress'), ['solvedIds'])
  assert.deepEqual(properties('/api/study-progress/{courseId}'), ['chapters', 'courseId', 'practices'])
})

// Digests are server-only (docs/server-only-answers.md). The check below is the old per-challenge digest check, run on a
// digest map; it covers the server file when COMS_ANSWERS_DIR is given and a fixture map always.
function digestProblems(ids, digests) {
  const found = []
  const seen = new Set()
  for (const id of ids) {
    const digest = digests[id]
    if (!/^[0-9a-f]{64}$/.test(digest ?? '')) found.push(`${id}: missing or malformed digest`)
    else if (seen.has(digest)) found.push(`${id}: duplicate digest`)
    else seen.add(digest)
  }
  for (const id of Object.keys(digests)) if (!ids.includes(id)) found.push(`${id}: digest for no challenge`)
  return found
}
const allIds = () => [...packs.map((pack) => pack.file), 'attachments.json'].flatMap((file) => JSON.parse(readFileSync(new URL(file, directory), 'utf8')).map((item) => item.id))

test('digest check accepts distinct digests and catches missing, malformed, duplicate and unknown ones', () => {
  const ids = ['a-one', 'a-two', 'a-three']
  const good = Object.fromEntries(ids.map((id, i) => [id, String(i).repeat(64)]))
  assert.deepEqual(digestProblems(ids, good), [])
  assert.equal(digestProblems(ids, { ...good, 'a-two': good['a-one'] }).length, 1)
  assert.equal(digestProblems(ids, { 'a-one': good['a-one'], 'a-two': 'zz' }).length, 2)
  assert.equal(digestProblems(ids, { ...good, 'no-such': 'f'.repeat(64) }).length, 1)
})

test('the server ctf-digests.json has a unique digest for every challenge (needs COMS_ANSWERS_DIR)',
  { skip: process.env.COMS_ANSWERS_DIR ? false : 'COMS_ANSWERS_DIR is not set; the digests are server-only' }, () => {
    const digests = JSON.parse(readFileSync(`${process.env.COMS_ANSWERS_DIR}/ctf-digests.json`, 'utf8'))
    assert.deepEqual(digestProblems(allIds(), digests), [])
  })
