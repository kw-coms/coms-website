// 랩 B의 순수 논리(HTTP 없음): 비밀을 앞에 붙인 해시 서명, 메시지 해석, 서명 확인.
import { createHash, timingSafeEqual } from 'node:crypto'

export const SECRET_LENGTH = 16
export const MAX_MESSAGE_BYTES = 512

/** The lab's weakness: SHA-256(secret ‖ message). */
export const sign = (secret, message) => createHash('sha256').update(secret).update(message).digest()

/** Hex text to bytes, or null when it is not an even run of hex digits of 1..max bytes. */
export function readHex(text, max = MAX_MESSAGE_BYTES) {
  if (text.length === 0 || text.length > max * 2 || text.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(text)) return null
  return Buffer.from(text, 'hex')
}

/** The message as the lab reads it: bytes as Latin-1, split at "&", each part at its first "=", a later key replaces an earlier one. */
export function parseMessage(bytes) {
  const fields = new Map()
  for (const part of bytes.toString('latin1').split('&')) {
    const at = part.indexOf('=')
    if (at > 0) fields.set(part.slice(0, at), part.slice(at + 1))
  }
  return fields
}

/** 'malformed' (not hex, wrong signature length), 'bad-signature', 'not-admin' (valid, role is not admin) or 'admin'. */
export function redeem(secret, messageHex, signatureHex) {
  const message = readHex(messageHex)
  const given = signatureHex.length === 64 ? readHex(signatureHex, 32) : null
  if (!message || !given) return 'malformed'
  if (!timingSafeEqual(sign(secret, message), given)) return 'bad-signature'
  return parseMessage(message).get('role') === 'admin' ? 'admin' : 'not-admin'
}
