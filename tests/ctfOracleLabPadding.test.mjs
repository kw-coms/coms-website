import assert from 'node:assert/strict'
import { createCipheriv, randomBytes } from 'node:crypto'
import { test } from 'node:test'
import { MAX_BATCH, checkTicket, makeTicket, parseBatch, sameText } from '../ctf-labs/crypto-padding-oracle/logic.mjs'

const fakeFlag = () => ['COMS', '{', randomBytes(12).toString('hex'), '}'].join('')
const key = randomBytes(16)

test('a genuine ticket opens and the three outcomes differ', () => {
  const ticket = makeTicket(key, fakeFlag())
  assert.equal(checkTicket(key, ticket), 'ok')
  const bytes = Buffer.from(ticket, 'base64url')
  // Damage the last byte of the IV-less last block's predecessor: the padding of the last block breaks.
  const badPadding = Buffer.from(bytes)
  badPadding[badPadding.length - 17] ^= 0x7f
  assert.equal(checkTicket(key, badPadding.toString('base64url')), 'padding')
  // Damage an earlier block: the padding stays valid but the JSON is gone.
  const badBody = Buffer.from(bytes)
  badBody[20] ^= 0xff
  assert.equal(checkTicket(key, badBody.toString('base64url')), 'format')
})

test('format errors: not base64url, not whole blocks, too short, too long', () => {
  for (const text of ['', 'AAAA', '!!!!', 'AA AA', Buffer.alloc(33).toString('base64url'), Buffer.alloc(16).toString('base64url'), 'A'.repeat(1025)])
    assert.equal(checkTicket(key, text), 'format', text.slice(0, 20))
})

test('a body that decrypts with good padding but is not the expected JSON is a format error', () => {
  const seal = (plain) => {
    const iv = randomBytes(16)
    const cipher = createCipheriv('aes-128-cbc', key, iv)
    return Buffer.concat([iv, cipher.update(plain), cipher.final()]).toString('base64url')
  }
  assert.equal(checkTicket(key, seal(Buffer.from('plain words'))), 'format')
  assert.equal(checkTicket(key, seal(Buffer.from('[1,2]'))), 'format')
  assert.equal(checkTicket(key, seal(Buffer.from('{"user":5}'))), 'format')
  assert.equal(checkTicket(key, seal(Buffer.from('{"user":"a"}'))), 'ok')
})

test('a ticket from another key is never ok', () => {
  assert.notEqual(checkTicket(randomBytes(16), makeTicket(key, fakeFlag())), 'ok')
})

test('batches: blank lines are skipped, 256 pass, 257 and none are refused', () => {
  assert.deepEqual(parseBatch('a\n\n b \r\nc\n'), { items: ['a', 'b', 'c'] })
  assert.equal(parseBatch(Array(MAX_BATCH).fill('x').join('\n')).items.length, 256)
  assert.deepEqual(parseBatch(Array(MAX_BATCH + 1).fill('x').join('\n')), { error: 'too-many' })
  assert.deepEqual(parseBatch('\n \n'), { error: 'empty' })
})

test('sameText is true only for equal text, and takes no early exit on the first differing character', () => {
  const flag = fakeFlag()
  assert.equal(sameText(flag, flag), true)
  assert.equal(sameText(flag.slice(0, -1), flag), false)
  assert.equal(sameText('', flag), false)
  assert.equal(sameText(flag + 'x', flag), false)
  // Equal-length inputs differing at the first or the last character take comparable time: the work is a fixed-size digest compare.
  const first = 'x' + flag.slice(1)
  const last = flag.slice(0, -1) + 'x'
  const time = (given) => { const start = process.hrtime.bigint(); for (let i = 0; i < 20_000; i += 1) sameText(given, flag); return Number(process.hrtime.bigint() - start) }
  time(first)
  const a = time(first)
  const b = time(last)
  assert.ok(Math.max(a, b) / Math.min(a, b) < 10, `first ${a} last ${b}`)
})
