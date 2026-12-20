// Public checks of the web-sqli-double-decode search (ctf-labs/web-sqli-double-decode/logic.mjs): honest searches, the quote
// filter, and the defended search. The inputs that DO award the flag are kept out of the public repository
// (secrets/answers/ctf-lab-solvers/, run by scripts/check-ctf-lab-solvers.mjs).
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { test } from 'node:test'
import { MAX_ROWS, MAX_TERM, openBoard } from '../ctf-labs/web-sqli-double-decode/logic.mjs'

const flag = ['COMS', '{', randomBytes(12).toString('hex'), '}'].join('')
const board = openBoard(flag)
// What the HTTP layer hands over for a query string: percent-decoded once, as URLSearchParams does.
const received = (query) => new URLSearchParams(`q=${query}`).get('q')
const leaks = (result) => JSON.stringify(result).includes(flag)

test('an honest search finds published titles and never the unpublished note', () => {
  const found = board.search(received('%EC%84%B8%EB%AF%B8%EB%82%98'))
  assert.deepEqual(found.rows.map((row) => row.title), ['세미나 일정 안내', '세미나 발표자 모집'])
  for (const query of ['', '%EC%9A%B4%EC%98%81%EC%A7%84', 'zzz', '%25', 'CTF', '_']) assert.equal(leaks(board.search(received(query))), false, query)
  assert.equal(board.search('').rows.length, 7)
})

test('the filter refuses a quote in the term as received, also when it was percent-encoded once', () => {
  for (const query of ["o'brien", 'o%27brien', '%22', '%27%20OR%201%3D1%20--']) {
    const result = board.search(received(query))
    assert.match(result.error, /따옴표/, query)
    assert.equal(leaks(result), false, query)
  }
})

test('a term the second decoding cannot read is an error, not a 500', () => {
  assert.equal(board.search(received('100%2525')).term, '100%')
  assert.match(board.search(received('100%25')).error, /% 표기/)
  assert.match(board.search('x'.repeat(MAX_TERM + 1)).error, /60자/)
})

test('the defended search binds the term: quotes are only text to it', () => {
  for (const term of ["' OR 1=1 --", "' UNION SELECT title, body FROM posts --", '" OR ""="']) {
    const result = board.safeSearch(term)
    assert.deepEqual(result.rows, [], term)
    assert.equal(leaks(result), false, term)
  }
  assert.deepEqual(board.safeSearch('세미나').rows.map((row) => row.title), ['세미나 일정 안내', '세미나 발표자 모집'])
  assert.equal(board.safeSearch('').rows.length, 7)
  assert.ok(MAX_ROWS >= 7)
})
