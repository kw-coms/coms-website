import assert from 'node:assert/strict'
import { test } from 'node:test'
import { capLine, capMessage, makeCap } from '../ctf-labs/_common/caps.mjs'

const clock = (start = 1_000_000) => { const time = { ms: start }; return { time, now: () => time.ms } }

test('the per-minute part refuses over the cap with the wait, and frees units as they age out', () => {
  const { time, now } = clock()
  const cap = makeCap({ perMinute: 10, total: 100, now })
  assert.deepEqual(cap.take(6), { ok: true })
  time.ms += 20_000
  assert.deepEqual(cap.take(4), { ok: true })
  assert.deepEqual(cap.take(1), { ok: false, reason: 'minute', wait: 40 }) // the first 6 units leave 60 s after they came
  time.ms += 40_000
  assert.deepEqual(cap.take(6), { ok: true })
  assert.deepEqual(cap.status(), { minute: 10, used: 16, perMinute: 10, total: 100 })
})

test('a refused request counts nothing and a batch is all or nothing', () => {
  const { now } = clock()
  const cap = makeCap({ perMinute: 10, total: 100, now })
  assert.equal(cap.take(11).ok, false)
  assert.equal(cap.status().used, 0)
  assert.equal(cap.take(8).ok, true)
  assert.equal(cap.take(3).ok, false)
  assert.equal(cap.status().used, 8)
})

test('the total part never refills, however long the wait', () => {
  const { time, now } = clock()
  const cap = makeCap({ perMinute: 5, total: 12, now })
  for (let i = 0; i < 12; i += 1) {
    assert.equal(cap.take(1).ok, true, String(i))
    time.ms += 13_000
  }
  assert.deepEqual(cap.take(1), { ok: false, reason: 'total', wait: null })
  time.ms += 3_600_000
  assert.deepEqual(cap.take(1), { ok: false, reason: 'total', wait: null })
})

test('the window is sliding: units spread over the minute free one by one', () => {
  const { time, now } = clock()
  const cap = makeCap({ perMinute: 3, total: 100, now })
  for (let i = 0; i < 3; i += 1) { cap.take(1); time.ms += 10_000 }
  assert.deepEqual(cap.take(1), { ok: false, reason: 'minute', wait: 30 })
  time.ms += 30_000
  assert.equal(cap.take(1).ok, true)
})

test('take rejects a count that is not a whole number from 1 up to the total, and counts nothing', () => {
  const cap = makeCap({ perMinute: 10, total: 20, now: clock().now })
  for (const n of [0, -1, 1.5, NaN, Infinity, '2', null, 21, Number.MAX_SAFE_INTEGER + 2]) assert.deepEqual(cap.take(n), { ok: false, reason: 'invalid', wait: null }, String(n))
  assert.equal(cap.status().used, 0)
  assert.deepEqual(cap.take(), { ok: true })
  assert.match(capMessage({ ok: false, reason: 'invalid', wait: null }), /올바르지 않습니다/)
})

test('the messages are Korean and the counters read from the cap', () => {
  const { now } = clock()
  const cap = makeCap({ perMinute: 2, total: 3, now })
  cap.take(2)
  assert.match(capMessage(cap.take(1)), /약 \d+초 뒤/)
  assert.match(capMessage({ ok: false, reason: 'total', wait: null }), /전체 질의를 모두 썼습니다/)
  assert.equal(capLine('시도', cap), '시도: 최근 1분 2 / 2, 전체 2 / 3')
})
