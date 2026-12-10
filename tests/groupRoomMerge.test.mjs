import assert from 'node:assert/strict'
import test from 'node:test'
import { mergeMessages } from '../src/pages/study/groups/studyGroupHelpers.ts'

const text = (id) => ({ id, authorProfileId: 'a', authorName: 'A', body: `m${id}`, deleted: false, createdAt: '2026-12-01T10:00:00' })
const gone = (id) => ({ id, authorProfileId: null, authorName: null, body: null, deleted: true, createdAt: '2026-12-01T10:00:00' })

test('a poll tombstone for an id outside the cache is remembered, so a late history page cannot restore the text', () => {
  const tombs = new Set()
  let cache = mergeMessages([], [text(10), text(11)], tombs, true)
  cache = mergeMessages(cache, [gone(5)], tombs, false) // deleted while older history is still in flight
  assert.deepEqual(cache.map((m) => m.id), [10, 11]) // no hole
  cache = mergeMessages(cache, [text(5), text(6)], tombs, true) // the delayed history response
  assert.equal(cache.find((m) => m.id === 5).deleted, true)
  assert.equal(cache.find((m) => m.id === 5).body, null)
  assert.equal(cache.find((m) => m.id === 6).body, 'm6')
})

test('a tombstone beats text for a cached message and is never undone by older text', () => {
  const tombs = new Set()
  let cache = mergeMessages([], [text(1), text(2)], tombs, true)
  cache = mergeMessages(cache, [gone(1)], tombs, false)
  assert.equal(cache[0].deleted, true)
  cache = mergeMessages(cache, [text(1)], tombs, true)
  assert.equal(cache[0].deleted, true)
  assert.equal(cache[0].body, null)
})

test('history pages keep their own tombstones as rows', () => {
  const cache = mergeMessages([], [gone(3), text(4)], new Set(), true)
  assert.deepEqual(cache.map((m) => [m.id, m.deleted]), [[3, true], [4, false]])
})

test('a late message turned into a deleted row keeps no author at all', () => {
  const tombs = new Set()
  let cache = mergeMessages([], [gone(7)], tombs, false)
  cache = mergeMessages(cache, [{ ...text(7), authorGeneration: '60' }], tombs, true)
  const row = cache.find((m) => m.id === 7)
  assert.equal(row.deleted, true)
  assert.equal(row.body, null)
  assert.equal(row.authorName, null)
  assert.equal(row.authorProfileId, null)
  assert.equal(row.authorGeneration, null)
})
