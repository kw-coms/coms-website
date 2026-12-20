// Public checks of the token labs' JWT code (ctf-labs/_common/jwt.mjs): the correct HS256 check the labs rely on.
// The inputs that DO award a flag are kept out of the public repository (secrets/answers/ctf-lab-solvers/, run by
// scripts/check-ctf-lab-solvers.mjs).
import assert from 'node:assert/strict'
import { createHmac, randomBytes } from 'node:crypto'
import { test } from 'node:test'
import { readToken, sign, verify } from '../ctf-labs/_common/jwt.mjs'

const key = randomBytes(32)
const later = () => Math.floor(Date.now() / 1000) + 600
const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')

test('a signed token verifies and its payload comes back', () => {
  const token = sign({ sub: '민수', role: 'member', exp: later() }, key)
  assert.equal(token.split('.').length, 3)
  assert.deepEqual(readToken(token).header, { alg: 'HS256', typ: 'JWT' })
  assert.equal(verify(token, key).sub, '민수')
})

test('signed is not hidden: anyone holding the token reads the payload without the key', () => {
  const token = sign({ sub: '민수', note: 'visible to the holder', exp: later() }, key)
  assert.equal(JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')).note, 'visible to the holder')
})

test('verify refuses another key, a changed payload, a changed or re-encoded signature, an expired token', () => {
  const token = sign({ sub: '민수', role: 'member', exp: later() }, key)
  const [header, , signature] = token.split('.')
  assert.equal(verify(token, randomBytes(32)), null)
  assert.equal(verify(`${header}.${part({ sub: '민수', role: 'admin', exp: later() })}.${signature}`, key), null)
  assert.equal(verify(`${token.slice(0, -1)}${token.endsWith('A') ? 'B' : 'A'}`, key), null)
  assert.equal(verify(`${token}=`, key), null)
  assert.equal(verify(sign({ sub: '민수', exp: Math.floor(Date.now() / 1000) - 1 }, key), key), null)
  assert.equal(verify(sign({ sub: '민수' }, key), key), null, 'no exp')
  assert.equal(verify(sign({ sub: '민수', exp: String(later()) }, key), key), null, 'exp must be a number')
})

test('verify fixes the algorithm: a header that names another one is refused even with a matching signature', () => {
  for (const alg of ['none', 'None', 'HS512', 'hs256', undefined]) {
    const body = `${part({ alg, typ: 'JWT' })}.${part({ sub: '민수', role: 'admin', exp: later() })}`
    const signature = createHmac('sha256', key).update(body).digest('base64url')
    assert.equal(verify(`${body}.${signature}`, key), null, String(alg))
    assert.equal(verify(`${body}.`, key), null, String(alg))
  }
})

test('malformed tokens are refused without throwing', () => {
  for (const token of ['', 'a', 'a.b', 'a.b.c.d', '..', 'e30..', '.e30.', 'e30.e30.!!', `${part([1])}.${part({})}.x`, `${part({})}.${part('x')}.x`,
    `${part({ alg: 'HS256' })}.bm90IGpzb24.x`, 'x'.repeat(5000), null, 42]) {
    assert.equal(verify(token, key), null, String(token).slice(0, 40))
  }
  assert.equal(readToken('e30.e30.').payload.constructor, Object)
})
