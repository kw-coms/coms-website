// HS256 JSON Web Tokens for the token labs (web-jwt-claim, web-jwt-none). `verify` is the correct check: the server fixes the
// algorithm, it never reads it from the token. A lab that teaches a broken check writes that check itself, next to its page.
import { createHmac, timingSafeEqual } from 'node:crypto'

export const MAX_TOKEN = 2048
const B64URL = /^[A-Za-z0-9_-]*$/
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const mac = (key, data) => createHmac('sha256', key).update(data).digest('base64url')

/** A signed token: header {"alg":"HS256","typ":"JWT"}, the payload as given, an HMAC-SHA256 signature over both. */
export function sign(payload, key) {
  const body = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}`
  return `${body}.${mac(key, body)}`
}

/** { pieces, header, payload } when the token is three base64url parts whose first two hold JSON objects, else null. Checks nothing else. */
export function readToken(token) {
  if (typeof token !== 'string' || token.length > MAX_TOKEN) return null
  const pieces = token.split('.')
  if (pieces.length !== 3 || !pieces.every((piece) => B64URL.test(piece)) || !pieces[0] || !pieces[1]) return null
  try {
    const [header, payload] = pieces.slice(0, 2).map((piece) => JSON.parse(Buffer.from(piece, 'base64url').toString('utf8')))
    return isObject(header) && isObject(payload) ? { pieces, header, payload } : null
  } catch {
    return null
  }
}

/** The payload while its `exp` (seconds) is in the future, else null. */
export const fresh = (payload, now = Date.now()) => (typeof payload.exp === 'number' && payload.exp * 1000 > now ? payload : null)

/** The payload when the token is HS256-signed with `key` (canonical encoding, constant-time compare) and not expired, else null. */
export function verify(token, key, now = Date.now()) {
  const read = readToken(token)
  if (!read || read.header.alg !== 'HS256') return null
  const expected = Buffer.from(mac(key, `${read.pieces[0]}.${read.pieces[1]}`))
  const given = Buffer.from(read.pieces[2])
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null
  return fresh(read.payload, now)
}
