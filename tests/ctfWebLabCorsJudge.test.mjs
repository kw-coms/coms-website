// Public checks of the web-cors lab's model (ctf-labs/web-cors/judge.mjs): the browser's CORS check, the sites a visitor may
// register, and the API's headers for honest origins. The inputs that DO award the flag are kept out of the public repository
// (secrets/answers/ctf-lab-solvers/, run by scripts/check-ctf-lab-solvers.mjs).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SITE, adminVisit, corsCheck, corsHeaders, registerable, safeAllows } from '../ctf-labs/web-cors/judge.mjs'

const O = 'https://other.example'
const allow = (origin, credentials = 'true') => ({ 'access-control-allow-origin': origin, 'access-control-allow-credentials': credentials })

test('the browser reads a credentialed answer only with an exact Allow-Origin and Allow-Credentials: true', () => {
  assert.equal(corsCheck(O, 'include', allow(O)).ok, true)
  assert.match(corsCheck(O, 'include', {}).why, /헤더가 없습니다/)
  assert.match(corsCheck(O, 'include', allow('*')).why, /\*/)
  for (const near of [`${O}/`, 'https://Other.example', 'http://other.example', `${O}:443`, `${O}, ${O}`, 'null', ` ${O}`]) {
    assert.equal(corsCheck(O, 'include', allow(near)).ok, false, near)
  }
  for (const credentials of [undefined, 'True', 'TRUE', '1', 'true ']) {
    const headers = { 'access-control-allow-origin': O, ...(credentials === undefined ? {} : { 'access-control-allow-credentials': credentials }) }
    assert.equal(corsCheck(O, 'include', headers).ok, false, String(credentials))
  }
})

test('without credentials "*" or the exact origin is enough', () => {
  assert.equal(corsCheck(O, 'omit', { 'access-control-allow-origin': '*' }).ok, true)
  assert.equal(corsCheck(O, 'same-origin', { 'access-control-allow-origin': O }).ok, true)
  assert.equal(corsCheck(O, 'omit', { 'access-control-allow-origin': SITE }).ok, false)
})

test('a visitor may register any https site outside club.example, serialized as a browser sends Origin', () => {
  assert.deepEqual(registerable('https://Other.Example:443/path?q=1#x'), { origin: O })
  assert.deepEqual(registerable('https://other.example:8443'), { origin: 'https://other.example:8443' })
  for (const owned of [SITE, 'https://www.club.example', 'https://api.club.example/', 'https://CLUB.example', 'https://club.example./', 'https://a.b.club.example']) {
    assert.match(registerable(owned).error, /동아리가 가진 도메인/, owned)
  }
  for (const bad of ['', 'other.example', 'http://other.example', 'ftp://other.example', 'https://user:pw@other.example', 'javascript:alert(1)', `https://${'a'.repeat(200)}.example`, null]) {
    assert.ok(registerable(bad).error, String(bad))
  }
})

test('honest origins: the club site is allowed, an unrelated site gets no CORS headers and its page cannot read', () => {
  assert.equal(corsHeaders(SITE)['access-control-allow-origin'], SITE)
  assert.equal(corsHeaders(SITE)['access-control-allow-credentials'], 'true')
  assert.deepEqual(corsHeaders(undefined), { vary: 'Origin' })
  for (const origin of [O, 'https://club.example.other.example', 'null', '']) {
    assert.equal(corsHeaders(origin)['access-control-allow-origin'], undefined, origin)
    assert.equal(adminVisit(origin).ok, false, origin)
  }
})

test('the defense is an exact allowlist: only the listed serialized origins are reflected', () => {
  assert.equal(safeAllows(SITE), true)
  assert.equal(safeAllows('https://www.club.example'), true)
  for (const near of [`${SITE}/`, 'https://api.club.example', 'http://club.example', `${SITE}:443`, 'https://CLUB.example', `${SITE}.other.example`, O]) {
    assert.equal(safeAllows(near), false, near)
    assert.equal(adminVisit(near, true).ok, false, near)
  }
})
