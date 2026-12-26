import assert from 'node:assert/strict'
import { dailyPick } from '../src/utils/dailyPick.ts'

const works = Array.from({ length: 13 }, (_, i) => i)
const on = (time) => dailyPick(works, 9, new Date(time))

assert.deepEqual(on('2026-12-26T00:01:00+09:00'), on('2026-12-26T23:59:00+09:00'), 'the same all day in Seoul')
assert.notDeepEqual(on('2026-12-26T23:59:00+09:00'), on('2026-12-27T00:01:00+09:00'), 'others the day after')
assert.equal(new Set(on('2026-12-26T12:00:00+09:00')).size, 9, 'no work twice')
assert.equal(new Set([...on('2026-12-26T12:00:00+09:00'), ...on('2026-12-27T12:00:00+09:00')]).size, 13, 'two days show all thirteen')
assert.deepEqual(dailyPick([1, 2], 9, new Date()), [1, 2], 'few works: all of them')
