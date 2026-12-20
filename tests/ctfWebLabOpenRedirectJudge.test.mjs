// Public checks of the web-open-redirect lab's model (ctf-labs/web-open-redirect/judge.mjs): which links the administrator
// clicks, how the server builds the Location, where the browser goes for honest return addresses, and the defended check.
// The inputs that DO award the flag are kept out of the public repository (secrets/answers/ctf-lab-solvers/, run by
// scripts/check-ctf-lab-solvers.mjs).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PARTNER, SITE, adminClicks, isClubHost, safeAllows, signIn, weakAllows, withCode } from '../ctf-labs/web-open-redirect/judge.mjs'

const authorize = (returnTo, path = '/sso/authorize') => new URL(`${SITE}${path}?return_to=${encodeURIComponent(returnTo)}`)

test('the administrator clicks only sign-in links of the club site', () => {
  assert.equal(adminClicks(authorize(`${PARTNER}/callback`).href).url.pathname, '/sso/authorize')
  assert.equal(adminClicks(authorize(`${PARTNER}/callback`, '/sso/authorize-safe').href).url.pathname, '/sso/authorize-safe')
  for (const link of ['https://other.example/sso/authorize?return_to=x', 'http://club.example/sso/authorize?return_to=x', 'https://club.example.other.example/sso/authorize',
    'https://study.club.example/sso/authorize', `${SITE}/sso/token`, `${SITE}/`, 'not a url', '', 'x'.repeat(600)]) {
    assert.ok(adminClicks(link).note, link)
  }
})

test('the Location is return_to with the code appended as a string', () => {
  assert.equal(withCode(`${PARTNER}/callback`, 'c0de'), `${PARTNER}/callback?code=c0de`)
  assert.equal(withCode(`${PARTNER}/callback?next=%2F`, 'c0de'), `${PARTNER}/callback?next=%2F&code=c0de`)
})

test('honest return addresses: the partner gets the code; anything not starting with the partner is refused', () => {
  const ok = signIn(authorize(`${PARTNER}/callback`), 'c0de')
  assert.equal(ok.target.host, 'study.club.example')
  assert.equal(ok.target.searchParams.get('code'), 'c0de')
  assert.equal(isClubHost(ok.target.hostname), true)
  for (const returnTo of ['https://other.example/', '//other.example/', '/callback', 'http://study.club.example/', `https://other.example/?r=${PARTNER}`, 'javascript:alert(1)']) {
    assert.match(signIn(authorize(returnTo), 'c0de').error, /허용된 주소/, returnTo)
  }
  assert.match(signIn(new URL(`${SITE}/sso/authorize`), 'c0de').error, /1~/)
})

test('a fragment stays in the browser: the destination never receives what follows "#"', () => {
  const result = signIn(authorize(`${PARTNER}/callback#top`), 'c0de')
  assert.equal(result.location, `${PARTNER}/callback#top?code=c0de`)
  assert.equal(result.target.search, '')
})

test('club hosts are club.example and its subdomains only', () => {
  for (const host of ['club.example', 'study.club.example', 'a.b.club.example', 'club.example.']) assert.equal(isClubHost(host), true, host)
  for (const host of ['other.example', 'club.example.other.example', 'xclub.example', 'example']) assert.equal(isClubHost(host), false, host)
})

test('the defense parses return_to and compares the origin exactly', () => {
  for (const returnTo of [`${PARTNER}/callback`, `${PARTNER}:443/callback?x=1`, 'https://STUDY.club.example/callback']) assert.equal(safeAllows(returnTo), true, returnTo)
  for (const returnTo of ['http://study.club.example/callback', SITE, 'https://other.example/', '/callback', 'not a url', '']) assert.equal(safeAllows(returnTo), false, returnTo)
  assert.equal(signIn(authorize(`${PARTNER}/callback`, '/sso/authorize-safe'), 'c0de').target.host, 'study.club.example')
  assert.equal(weakAllows(`${PARTNER}/callback`), true)
})

test('control characters in return_to are refused, and a host with an empty label goes nowhere', () => {
  for (const path of ['/sso/authorize', '/sso/authorize-safe']) {
    assert.match(signIn(authorize(`${PARTNER}/callback\r\nX: 1`, path), 'c0de').error, /제어 문자/, path)
    assert.match(signIn(authorize(`${PARTNER}/call\tback`, path), 'c0de').error, /제어 문자/, path)
  }
  assert.equal(signIn(authorize(`${PARTNER}../callback`), 'c0de').target, null)
  assert.equal(signIn(authorize(`${PARTNER}./callback`), 'c0de').target.hostname, 'study.club.example.')
})
