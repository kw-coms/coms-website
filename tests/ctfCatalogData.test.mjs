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
const packs = [...sections.flatMap((section) => [
  { section, file: `${section}.json`, expected: starterLevels },
  { section, file: `${section}-more.json`, expected: expandedLevels },
]), { section: 'misc', file: 'misc.json', expected: expandedLevels },
  ...[...sections, 'misc'].map((section) => ({ section, file: `${section}-tech.json`, expected: techniqueLevels })),
  // Reversing and steganography started as their own categories with one balanced pack each.
  ...['reversing', 'stego'].map((section) => ({ section, file: `${section}.json`, expected: { BEGINNER: 4, INTERMEDIATE: 4, ADVANCED: 4 } }))]

test('the CTF categories preserve the first packs and add unique digest-only challenges', () => {
  assert.deepEqual(readdirSync(directory).filter((file) => file.endsWith('.json')).sort(), [...packs.map((pack) => pack.file), 'attachments.json'].sort())
  const ids = new Set()
  const titles = new Set()
  const digests = new Set()

  for (const { section, file, expected } of packs) {
    const exercises = JSON.parse(readFileSync(new URL(file, directory), 'utf8'))
    assert.equal(exercises.length, Object.values(expected).reduce((sum, count) => sum + count, 0), file)
    const levels = { BEGINNER: 0, INTERMEDIATE: 0, ADVANCED: 0 }
    for (const exercise of exercises) {
      const { id, title, category, difficulty, briefing, summary, hint, flagFormat, artifacts, answerDigest } = exercise
      assert.match(id, new RegExp(`^${section}-[a-z0-9-]+$`))
      assert.equal(ids.has(id), false)
      assert.equal(titles.has(title), false)
      assert.equal(digests.has(answerDigest), false)
      assert.equal(Object.hasOwn(exercise, 'answer'), false)
      ids.add(id)
      titles.add(title)
      digests.add(answerDigest)
      assert.equal(category.toLowerCase(), section)
      assert.ok(Object.hasOwn(levels, difficulty), `${id} has an unknown difficulty`)
      levels[difficulty] += 1
      assert.match(answerDigest, /^[0-9a-f]{64}$/)
      for (const text of [title, briefing, summary, hint, flagFormat]) assert.ok(text?.trim(), id)
      assert.ok(artifacts.length > 0, id)
      const filenames = new Set()
      for (const { name, content } of artifacts) {
        assert.match(name, /^[a-zA-Z0-9_-]+\.[a-zA-Z0-9.]+$/)
        assert.equal(filenames.has(name), false)
        assert.ok(content?.trim(), `${id}/${name}`)
        filenames.add(name)
      }
    }
    assert.deepEqual(levels, expected, file)
  }
  // Challenges that ship downloadable files: statements carry no artifact text, and every listed file is checked byte for byte.
  const withFiles = JSON.parse(readFileSync(new URL('attachments.json', directory), 'utf8'))
  assert.equal(withFiles.length, 4)
  for (const exercise of withFiles) {
    const { id, title, category, answerDigest, attachments } = exercise
    assert.ok(id.startsWith(`${category.toLowerCase()}-`) && /^[a-z0-9-]+$/.test(id), id)
    assert.equal(ids.has(id) || titles.has(title) || digests.has(answerDigest), false, id)
    ids.add(id); titles.add(title); digests.add(answerDigest)
    assert.match(answerDigest, /^[0-9a-f]{64}$/)
    assert.ok(attachments.length > 0, id)
    for (const { name, size, sha256 } of attachments) {
      assert.match(name, /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/)
      assert.ok(size > 0 && size <= 5 * 1024 * 1024, `${id}/${name}`)
      const bytes = readFileSync(new URL(`files/${id}/${name}`, directory))
      assert.equal(bytes.length, size, `${id}/${name}`)
      assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256, `${id}/${name}`)
    }
  }
  assert.equal(ids.size, 244)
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
