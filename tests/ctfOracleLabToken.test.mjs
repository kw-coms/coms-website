import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { test } from 'node:test'
import { JavaRandom, makeToken, sameToken } from '../ctf-labs/crypto-predictable-token/logic.mjs'

// Values from a JDK 17 (jshell / a one-file Java program): new Random(seed).nextInt() four times.
const VECTORS = [
  [42, [-1170105035, 234785527, -1360544799, 205897768]],
  [123456789012345, [-1421006947, -2071311287, -583755257, -1678701992]],
]

test('nextInt matches java.util.Random for known seeds', () => {
  for (const [seed, expected] of VECTORS) {
    const random = new JavaRandom(seed)
    assert.deepEqual(expected.map(() => random.nextInt()), expected, String(seed))
  }
})

test('a token is two nextInt outputs as 16 hex digits, negative values as unsigned', () => {
  assert.equal(makeToken(new JavaRandom(42)), (-1170105035 >>> 0).toString(16) + (234785527).toString(16).padStart(8, '0'))
  assert.match(makeToken(new JavaRandom(BigInt(`0x${randomBytes(8).toString('hex')}`))), /^[0-9a-f]{16}$/)
})

test('the generator is predictable: the next outputs follow from one token (the weakness the lab teaches)', () => {
  const random = new JavaRandom(7)
  const [a, b] = [random.nextInt(), random.nextInt()]
  const rest = [random.nextInt(), random.nextInt()]
  // The upper 32 of 48 state bits are the output; 2^16 candidates for the rest of the first state reproduce the second output.
  const MASK = (1n << 48n) - 1n
  const step = (state) => (state * 0x5DEECE66Dn + 0xBn) & MASK
  let found = null
  for (let low = 0n; low < 65536n; low += 1n) {
    const state = (BigInt(a >>> 0) << 16n) | low
    if (Number(BigInt.asIntN(32, step(state) >> 16n)) === b) found = state
  }
  assert.notEqual(found, null)
  const after = step(step(found))
  assert.equal(Number(BigInt.asIntN(32, after >> 16n)), rest[0])
  assert.equal(Number(BigInt.asIntN(32, step(after) >> 16n)), rest[1])
})

test('sameToken is true only for equal text', () => {
  assert.equal(sameToken('0123456789abcdef', '0123456789abcdef'), true)
  assert.equal(sameToken('0123456789abcdee', '0123456789abcdef'), false)
  assert.equal(sameToken('', '0123456789abcdef'), false)
})
