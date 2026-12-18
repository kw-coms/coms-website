import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { test } from 'node:test'
import { SECRET_LENGTH, parseMessage, readHex, redeem, sign } from '../ctf-labs/crypto-prefix-hash/logic.mjs'

const secret = randomBytes(SECRET_LENGTH)
const hex = (text) => Buffer.from(text, 'latin1').toString('hex')
const signed = (text) => sign(secret, Buffer.from(text, 'latin1')).toString('hex')

test('the signature is SHA-256(secret || message)', () => {
  const message = Buffer.from('user=guest&amount=1000')
  assert.equal(sign(secret, message).toString('hex'), createHash('sha256').update(Buffer.concat([secret, message])).digest('hex'))
})

test('hex parsing: even runs of hex digits, within the size cap, bytes such as 0x80 and 0x00 allowed', () => {
  assert.deepEqual(readHex('80000aFF'), Buffer.from([0x80, 0, 0x0a, 0xff]))
  for (const text of ['', 'abc', 'zz', '0x80', ' 80', '80 ', 'ab'.repeat(513)]) assert.equal(readHex(text), null, text)
  assert.equal(readHex('ab'.repeat(512)).length, 512)
})

test('the message is read as Latin-1 fields, a later key overrides an earlier one', () => {
  const fields = parseMessage(Buffer.from('user=guest&role=member&amount=1\u0080\u0000\u0000&role=admin', 'latin1'))
  assert.equal(fields.get('role'), 'admin')
  assert.equal(fields.get('amount'), '1\u0080\u0000\u0000')
  assert.equal(parseMessage(Buffer.from('=x&novalue&a=b=c')).get('a'), 'b=c')
  assert.equal(parseMessage(Buffer.from('__proto__=x&role=a')).get('__proto__'), 'x')
})

test('redeem: malformed, bad signature, valid but not admin, admin', () => {
  const good = 'user=guest&role=admin'
  assert.equal(redeem(secret, hex(good), signed(good)), 'admin')
  assert.equal(redeem(secret, hex('user=guest&amount=1000'), signed('user=guest&amount=1000')), 'not-admin')
  assert.equal(redeem(secret, hex('role=admin&role=member'), signed('role=admin&role=member')), 'not-admin')
  assert.equal(redeem(secret, hex(good), signed('user=guest&role=admin&x')), 'bad-signature')
  assert.equal(redeem(randomBytes(SECRET_LENGTH), hex(good), signed(good)), 'bad-signature')
  assert.equal(redeem(secret, 'not hex', signed(good)), 'malformed')
  assert.equal(redeem(secret, hex(good), signed(good).slice(2)), 'malformed')
  assert.equal(redeem(secret, hex(good), 'z'.repeat(64)), 'malformed')
  assert.equal(redeem(secret, '', ''), 'malformed')
})

test('the signature compare is constant time: it goes through timingSafeEqual', async () => {
  const { readFileSync } = await import('node:fs')
  const source = readFileSync(new URL('../ctf-labs/crypto-prefix-hash/logic.mjs', import.meta.url), 'utf8')
  assert.match(source, /timingSafeEqual\(sign\(secret, message\), given\)/)
  assert.doesNotMatch(source, /(?:===|!==|==|!=)\s*(?:given|signature)|(?:given|signature)\.equals/)
})
