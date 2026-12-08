import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { qrModules } from '../src/utils/qrCode.ts'

// Version by length: 16 data bytes fit version 1 at level M only up to 14 bytes of text.
assert.equal(qrModules('a'.repeat(14)).length, 21)
assert.equal(qrModules('a'.repeat(15)).length, 25)
// The room link: origin + path + a 43-character code is 84 bytes, version 5 (37 modules).
const link = `https://coms.kw.ac.kr/room/check-in#code=${'A'.repeat(43)}`
const m = qrModules(link)
assert.equal(m.length, 37)
assert.deepEqual(qrModules(link), m)
assert.notDeepEqual(qrModules(link.replace('AAAA', 'AAAB')), m)

// Finder patterns: a 7x7 dark ring around a 3x3 dark centre at three corners, light separator beside it.
for (const [ox, oy] of [[0, 0], [m.length - 7, 0], [0, m.length - 7]]) {
  for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) {
    const ring = x === 0 || x === 6 || y === 0 || y === 6
    const centre = x >= 2 && x <= 4 && y >= 2 && y <= 4
    assert.equal(m[oy + y][ox + x], ring || centre, `finder at ${ox},${oy} (${x},${y})`)
  }
}
// Timing pattern alternates along row and column 6.
for (let i = 8; i < m.length - 8; i++) { assert.equal(m[6][i], i % 2 === 0); assert.equal(m[i][6], i % 2 === 0) }
// Golden: the exact modules for a fixed link, so a change to masking, format bits or encoding shows up.
const golden = qrModules(`https://coms.kw.ac.kr/room/check-in#code=${'A'.repeat(43)}`)
const digest = createHash('sha256').update(golden.map((row) => row.map((v) => (v ? '1' : '0')).join('')).join('\n')).digest('hex')
assert.equal(digest, '2dabe7aceeda31e219706027042d4499f46c1a99360ec83932d01bff542a7b6a')
assert.throws(() => qrModules('x'.repeat(300)), /너무 깁니다/)
console.log('qrCode ok')
