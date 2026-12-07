import test from 'node:test'
import assert from 'node:assert/strict'
import { parseServerTime } from '../src/pages/ctf/ctfTime.ts'

test('zoneless server time is KST, offsets are kept, long fractions are cut', () => {
  assert.equal(parseServerTime('2026-12-07T23:30:00').at.toISOString(), '2026-12-07T14:30:00.000Z')
  assert.equal(parseServerTime('2026-12-07T23:30:00.123456').at.toISOString(), '2026-12-07T14:30:00.123Z')
  assert.equal(parseServerTime('2026-12-07T23:30:00.123456Z').at.toISOString(), '2026-12-07T23:30:00.123Z')
  assert.equal(parseServerTime('2026-12-07T23:30:00z').at.toISOString(), '2026-12-07T23:30:00.000Z')
  assert.equal(parseServerTime('2026-12-07T23:30:00-0500').at.toISOString(), '2026-12-08T04:30:00.000Z')
  assert.equal(parseServerTime('2026-12-07T23:30:00+09:00').at.toISOString(), '2026-12-07T14:30:00.000Z')
})
