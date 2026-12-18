// 랩 A의 순수 논리(HTTP 없음): 티켓 만들기, 티켓 검사의 세 가지 결과, 상수 시간 비교.
import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto'

export const MAX_BATCH = 256
export const MAX_ITEM_CHARS = 1024

/** IV ‖ AES-128-CBC(PKCS#7) of a small JSON holding the note, base64url. */
export function makeTicket(key, note, iv = randomBytes(16)) {
  const cipher = createCipheriv('aes-128-cbc', key, iv)
  const plain = Buffer.from(JSON.stringify({ user: 'member', note }))
  return Buffer.concat([iv, cipher.update(plain), cipher.final()]).toString('base64url')
}

/**
 * The lab's weakness: three answers that differ. 'padding' is a PKCS#7 failure, 'format' is anything else wrong
 * (not base64url, not whole blocks, the plaintext is not the expected JSON), 'ok' is a ticket that opened.
 */
export function checkTicket(key, text) {
  if (text.length > MAX_ITEM_CHARS || !/^[A-Za-z0-9_-]+$/.test(text)) return 'format'
  const bytes = Buffer.from(text, 'base64url')
  if (bytes.length < 32 || bytes.length % 16 !== 0) return 'format'
  const decipher = createDecipheriv('aes-128-cbc', key, bytes.subarray(0, 16))
  decipher.setAutoPadding(false)
  const plain = Buffer.concat([decipher.update(bytes.subarray(16)), decipher.final()])
  const pad = plain[plain.length - 1]
  if (pad < 1 || pad > 16) return 'padding'
  for (let i = plain.length - pad; i < plain.length; i += 1) if (plain[i] !== pad) return 'padding'
  try {
    const body = JSON.parse(plain.subarray(0, plain.length - pad).toString('utf8'))
    return body !== null && typeof body === 'object' && typeof body.user === 'string' ? 'ok' : 'format'
  } catch {
    return 'format'
  }
}

/** Newline-separated tickets: { items } (blank lines skipped) or { error: 'empty' | 'too-many' }. */
export function parseBatch(text) {
  const items = text.split('\n').map((line) => line.trim()).filter(Boolean)
  if (items.length === 0) return { error: 'empty' }
  if (items.length > MAX_BATCH) return { error: 'too-many' }
  return { items }
}

/** Equality that takes the same time wherever the two texts differ. */
export function sameText(given, expected) {
  const digest = (text) => createHash('sha256').update(text).digest()
  return timingSafeEqual(digest(given), digest(expected))
}
