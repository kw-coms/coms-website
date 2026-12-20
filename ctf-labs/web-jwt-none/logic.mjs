// The lab's token check, kept apart from the page so tests can run it (tests/ctfWebLabJwt.test.mjs). The correct check is
// `verify` in ../_common/jwt.mjs (the server fixes HS256); this one lets the token's own header choose.
import { fresh, readToken, verify } from '../_common/jwt.mjs'

/** The payload when the token passes the check its header names, else null. */
export function headerTrustingVerify(token, key, now = Date.now()) {
  const read = readToken(token)
  if (!read) return null
  // The lab's weakness: "alg" comes from the token, and "none" (an unsecured JWT, RFC 7519 section 6: empty signature)
  // means no signature check at all.
  if (read.header.alg === 'none') return read.pieces[2] === '' ? fresh(read.payload, now) : null
  return read.header.alg === 'HS256' ? verify(token, key, now) : null
}
