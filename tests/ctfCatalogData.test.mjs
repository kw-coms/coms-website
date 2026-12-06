import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'

const directory = new URL('../backend/src/main/resources/ctf/', import.meta.url)
const sections = ['app', 'crypto', 'forensics', 'logs', 'network', 'web']

test('the six practice categories contain distinct challenges and only digest answer keys', () => {
  assert.deepEqual(readdirSync(directory).filter((file) => file.endsWith('.json')).sort(), sections.map((section) => `${section}.json`))
  const ids = new Set()
  const titles = new Set()
  const digests = new Set()

  for (const section of sections) {
    const exercises = JSON.parse(readFileSync(new URL(`${section}.json`, directory), 'utf8'))
    assert.equal(exercises.length, 8, section)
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
    assert.deepEqual(levels, { BEGINNER: 3, INTERMEDIATE: 3, ADVANCED: 2 }, section)
  }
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
