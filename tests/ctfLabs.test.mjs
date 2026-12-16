import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CTF_LAB_BY_CHALLENGE, LAB_IDLE_MS, classifyLabError, formatRemaining, idleEndsAt, labForChallenge, labPath, retryText, speakRemaining } from '../src/pages/ctf/ctfLabs.ts'

test('a challenge maps to its lab; a challenge with none, or a prototype name, does not', () => {
  assert.equal(labForChallenge('lab-sample'), 'sample')
  assert.equal(labForChallenge('web-session-order'), undefined)
  for (const name of ['__proto__', 'constructor', 'toString', '']) assert.equal(labForChallenge(name), undefined)
  assert.equal(labForChallenge('web-x', { 'web-x': 'web-1' }), 'web-1')
  assert.ok(Object.values(CTF_LAB_BY_CHALLENGE).every((lab) => /^[a-z][a-z0-9-]{1,31}$/.test(lab)), 'lab ids follow the server catalog pattern')
})

test('only a 16-hex id becomes a frame address', () => {
  assert.equal(labPath('0123456789abcdef'), '/ctf-lab/i/0123456789abcdef/')
  for (const bad of ['', '0123456789ABCDEF', '0123456789abcde', '0123456789abcdef0', '../../etc/passwd', '0123456789abcdef/../x', 'javascript:alert(1)']) assert.equal(labPath(bad), null, bad)
})

test('clock text', () => {
  assert.equal(formatRemaining(60 * 60_000), '60:00')
  assert.equal(formatRemaining(61_000), '1:01')
  assert.equal(formatRemaining(1), '0:01')
  assert.equal(formatRemaining(-5), '0:00')
  assert.equal(speakRemaining(125_000), '2분 5초')
  assert.equal(speakRemaining(9_000), '9초')
})

test('the idle estimate never outlives the lifetime', () => {
  assert.equal(idleEndsAt({ id: 'x', expiresAt: 10_000_000, activityAt: 1_000 }), 1_000 + LAB_IDLE_MS)
  assert.equal(idleEndsAt({ id: 'x', expiresAt: 5_000, activityAt: 1_000 }), 5_000)
})

test('every API failure gets a Korean message, a next step and a kind that never rests on colour', () => {
  const cases = [
    [{ status: 401 }, 'login', /로그인/],
    [{ status: 403 }, 'members', /준회원/],
    [{ status: 404 }, 'disabled', /실습 준비 중/],
    [{ status: 429, retryAfterSec: 120 }, 'quota', /시작/],
    [{ status: 503 }, 'busy', /자리/],
    [{ isNetworkError: true, message: 'x' }, 'network', /연결/],
    [new TypeError('Failed to fetch'), 'network', /연결/],
    [{ status: 500 }, 'other', /시작하지 못했어요/],
  ]
  for (const [input, kind, title] of cases) {
    const result = classifyLabError(input)
    assert.equal(result.kind, kind)
    assert.match(result.title, title)
    assert.match(result.hint, /[가-힣]/)
  }
  assert.equal(classifyLabError({ status: 429, retryAfterSec: 120 }).retryAfterSec, 120)
  assert.equal(classifyLabError({ status: 429 }).retryAfterSec, undefined)
})

test('retry hint is empty without a Retry-After, seconds when short, minutes when long', () => {
  assert.equal(retryText(undefined), '')
  assert.equal(retryText(0), '')
  assert.match(retryText(45), /45초/)
  assert.match(retryText(120), /2분/)
  assert.match(retryText(3600), /60분/)
})

test('the API client keeps a Retry-After header on the error', async () => {
  const { throwApiError } = await import('../src/services/apiClient.ts')
  const caught = (response) => throwApiError(response).then(() => null, (error) => error)
  assert.equal((await caught(new Response('{}', { status: 429, headers: { 'Retry-After': '90' } }))).retryAfterSec, 90)
  assert.equal((await caught(new Response('{}', { status: 429, headers: { 'Retry-After': 'soon' } }))).retryAfterSec, undefined)
  assert.equal((await caught(new Response('{}', { status: 503 }))).retryAfterSec, undefined)
})
