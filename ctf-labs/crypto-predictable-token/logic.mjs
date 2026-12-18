// 랩 C의 순수 논리(HTTP 없음): java.util.Random과 같은 48비트 선형 합동 생성기와 토큰 만들기.
import { createHash, timingSafeEqual } from 'node:crypto'

const MULTIPLIER = 0x5DEECE66Dn
const INCREMENT = 0xBn
const MASK = (1n << 48n) - 1n

/** java.util.Random: `new JavaRandom(seed)` is `new Random(seed)`. */
export class JavaRandom {
  #state
  constructor(seed) { this.#state = (BigInt(seed) ^ MULTIPLIER) & MASK }
  next(bits) {
    this.#state = (this.#state * MULTIPLIER + INCREMENT) & MASK
    return Number(BigInt.asIntN(32, this.#state >> BigInt(48 - bits)))
  }
  nextInt() { return this.next(32) }
}

/** A reset token: two nextInt outputs as 16 hex digits. */
export function makeToken(random) {
  const hex = (value) => (value >>> 0).toString(16).padStart(8, '0')
  return hex(random.nextInt()) + hex(random.nextInt())
}

/** Equality that takes the same time wherever the two texts differ. */
export function sameToken(given, expected) {
  const digest = (text) => createHash('sha256').update(text).digest()
  return timingSafeEqual(digest(given), digest(expected))
}
