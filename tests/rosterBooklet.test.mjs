import assert from 'node:assert/strict'
import { addressRows, bookletPhone, termRows } from '../src/features/rosterBooklet/rosterBooklet.ts'

// 가상의 이름만 쓴다.
const rows = addressRows([
  { name: '다다다', generation: '10', email: 'c@example.test', phone: '01000000003' },
  { name: '나나나', generation: 9 },
  { name: '가가가', generation: '10기' },
  { name: '마마마', generation: null },
  { name: '라라라', generation: 2 },
])
assert.deepEqual(rows.map((r) => r.name), ['라라라', '나나나', '가가가', '다다다', '마마마'])
assert.deepEqual(rows.map((r) => r.generation), ['2', '9', '10', '10', ''])
assert.deepEqual(rows[1], { name: '나나나', generation: '9', email: '', phone: '' })
assert.equal(rows[3].phone, '010-0000-0003')

assert.equal(bookletPhone('01012345678'), '010-1234-5678')
assert.equal(bookletPhone('010-1234-5678'), '010-1234-5678')
assert.equal(bookletPhone('010 1234 5678'), '010-1234-5678')
assert.equal(bookletPhone('02-123-4567'), '02-123-4567')
assert.equal(bookletPhone('0101234567'), '0101234567')
assert.equal(bookletPhone('010-1234-5678 (부모님)'), '010-1234-5678 (부모님)')
assert.equal(addressRows([{ name: '가', generation: '12기(편입3)' }])[0].generation, '12')
assert.equal(bookletPhone(''), '')
assert.equal(bookletPhone(null), '')

assert.deepEqual(termRows([
  { year: 2026, officers: [{ role: 'PRESIDENT', name: '가가가' }, { role: 'VICE_PRESIDENT', name: '나나나' }, { role: 'PRESIDENT', name: '다다다' }, { role: 'VICE_PRESIDENT', name: '라라라' }] },
  { year: 2018, officers: [{ role: 'PRESIDENT', name: '마마마' }] },
]), [
  { year: 2026, presidents: '가가가, 다다다', vices: '나나나, 라라라' },
  { year: 2018, presidents: '마마마', vices: '' },
])
console.log('rosterBooklet ok')
