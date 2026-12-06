import assert from 'node:assert/strict'
import test from 'node:test'
import { readSqlDraft, saveSqlDraft } from '../src/pages/study/practice/sqlDraftStorage.ts'

test('SQL drafts stay with their account and exercise on a shared browser', () => {
  const values = new Map()
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  } })
  try {
    saveSqlDraft('student-1', 'sql-read-seminars', 'SELECT 1')
    assert.equal(readSqlDraft('student-1', 'sql-read-seminars', 'starter'), 'SELECT 1')
    assert.equal(readSqlDraft('student-2', 'sql-read-seminars', 'starter'), 'starter')
    assert.equal(readSqlDraft('student-1', 'sql-read-kinds', 'starter'), 'starter')
    saveSqlDraft('student-2', 'sql-read-seminars', 'SELECT 2')
    assert.equal(readSqlDraft('student-1', 'sql-read-seminars', 'starter'), 'SELECT 1')
    assert.equal(readSqlDraft('student-2', 'sql-read-seminars', 'starter'), 'SELECT 2')
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  }
})
