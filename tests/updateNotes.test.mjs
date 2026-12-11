import assert from 'node:assert/strict'
import { test } from 'node:test'
import { claimUpdateNote, LATEST_UPDATE_NOTE, shouldShowUpdateNote, UPDATE_NOTES, UPDATE_NOTE_SEEN_KEY } from '../src/updateNotes.ts'

test('the announcement requires a newer note and an existing visit', () => {
  for (const seen of [null, '', 'invalid', LATEST_UPDATE_NOTE, '2099-01-01:01']) {
    assert.equal(shouldShowUpdateNote(seen, LATEST_UPDATE_NOTE), false)
  }
  assert.equal(shouldShowUpdateNote('2026-12-11:05', LATEST_UPDATE_NOTE), true)
  assert.equal(shouldShowUpdateNote('2026-12-12:01', LATEST_UPDATE_NOTE), true, 'a same-day note may be newer')
})

test('the first visit sets a baseline and a newer note can only be claimed once', () => {
  const data = new Map()
  const storage = { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) }
  assert.equal(claimUpdateNote(storage, '2026-12-11:05'), false)
  assert.equal(claimUpdateNote(storage), true)
  assert.equal(claimUpdateNote(storage), false)
  assert.equal(claimUpdateNote(storage, '2026-12-11:05'), false, 'a stale tab must not roll back the marker')
  assert.equal(data.get(UPDATE_NOTE_SEEN_KEY), LATEST_UPDATE_NOTE)
  assert.equal(claimUpdateNote({ ...storage, getItem: () => '2026-12-11:05', setItem() { throw new Error('Quota exceeded') } }), false)
})

test('note groups and identifiers are unique and newest first', () => {
  const keys = UPDATE_NOTES.flatMap(({ date, notes }) => notes.map(({ id }) => `${date}:${id}`))
  assert.deepEqual(keys, [...new Set(keys)].sort().reverse())
  assert.equal(LATEST_UPDATE_NOTE, keys[0])
})
