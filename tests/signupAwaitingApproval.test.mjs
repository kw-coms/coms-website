// A signup through a roster row without an email ends with the email verified but no account:
// the page has to say it is waiting for the officers and what the person can do meanwhile,
// instead of "계정이 생성되었습니다".
import './setupDom.mjs'
import assert from 'node:assert/strict'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
// Reduced motion: useScrollReveal marks everything revealed and needs no IntersectionObserver.
window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} })

const { default: Signup } = await import('../src/pages/Signup.tsx')

let awaitingApproval = true
let attemptGone = false
const ATTEMPT_KEY = 'kwcoms-signup-attempt:v1'
const GONE_MESSAGE = '이 화면의 가입 신청은 다시 신청되었거나 만료되어 더 이상 이어갈 수 없습니다. 가입 정보를 확인하고 다시 제출해 주세요.'
let storedDuringCode = null
let issuedTokens = 0
const requests = []
const bodies = []
globalThis.fetch = async (url, init = {}) => {
  const path = String(url)
  requests.push(path)
  bodies.push({ path, body: init.body ? JSON.parse(init.body) : null })
  if (path === '/api/auth/signup') {
    issuedTokens += 1
    return Response.json({
      studentId: '2026999991', name: '가상일', message: '회원가입 신청이 완료되었습니다.', attemptToken: `token-${issuedTokens}`,
    }, { status: 202 })
  }
  if (path === '/api/auth/email-verification/confirm-signup') {
    if (attemptGone) return Response.json({ message: GONE_MESSAGE }, { status: 410 })
    return Response.json({ message: '이메일 인증이 완료되었습니다.', emailVerified: true, awaitingApproval })
  }
  throw new Error(`Unexpected request: ${path}`)
}

const flush = async () => {
  for (let turn = 0; turn < 5; turn += 1) {
    await act(async () => { await new Promise((resolve) => setImmediate(resolve)) })
  }
}

function setValue(element, value) {
  const prototype = element.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, value)
  element.dispatchEvent(new window.Event('input', { bubbles: true }))
}

async function signUpAndVerify() {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => { root.render(createElement(MemoryRouter, null, createElement(Signup, { onBack: () => {} }))) })
  await act(async () => {
    setValue(container.querySelector('#studentId'), '2026999991')
    setValue(container.querySelector('#name'), '가상일')
    setValue(container.querySelector('#email'), 'one@example.invalid')
    setValue(container.querySelector('#phone'), '01000001111')
    setValue(container.querySelector('#password'), 'Password1!')
    setValue(container.querySelector('#passwordConfirm'), 'Password1!')
    setValue(container.querySelector('#aspiration'), '열심히 하겠습니다.')
    ;[...container.querySelectorAll('button')].find((button) => button.textContent.trim() === '웹').click()
  })
  await act(async () => { container.querySelector('form').requestSubmit() })
  await flush()
  // Back to the form to fix something, then submit again: the edit carries this browser's token.
  await act(async () => {
    ;[...container.querySelectorAll('button')].find((button) => button.textContent.includes('가입 정보 수정 후 다시 제출')).click()
  })
  await act(async () => { container.querySelector('form').requestSubmit() })
  await flush()
  storedDuringCode = window.sessionStorage.getItem(ATTEMPT_KEY)
  await act(async () => { setValue(container.querySelector('input[autocomplete="one-time-code"]'), '123456') })
  await act(async () => { container.querySelectorAll('form')[0].requestSubmit() })
  await flush()
  const text = container.textContent
  await act(async () => { root.unmount() })
  container.remove()
  return text
}

const waitingText = await signUpAndVerify()
assert.ok(requests.includes('/api/auth/email-verification/confirm-signup'), 'the code was submitted')
// The attempt token goes from the start response into the edit and the confirm, never a URL.
const signupBodies = bodies.filter((entry) => entry.path === '/api/auth/signup').map((entry) => entry.body)
assert.equal(signupBodies[0].attemptToken, null, 'a first submission has no token yet')
assert.equal(signupBodies[1].attemptToken, 'token-1', 'the edit carries the token the start returned')
const confirmBody = bodies.find((entry) => entry.path === '/api/auth/email-verification/confirm-signup').body
assert.equal(confirmBody.attemptToken, 'token-2', 'confirm carries the latest token')
assert.ok(requests.every((path) => !path.includes('token-')), 'the token is never put in a URL')
// Kept for this tab during the code step so a reload does not lose it, never in localStorage,
// and dropped once the signup reaches the waiting notice.
assert.equal(JSON.parse(storedDuringCode).token, 'token-2')
assert.equal(JSON.parse(storedDuringCode).studentId, '2026999991')
assert.ok(!JSON.stringify({ ...window.localStorage }).includes('token-'), 'never in localStorage')
assert.equal(window.sessionStorage.getItem(ATTEMPT_KEY), null)
assert.match(waitingText, /운영진 확인을 기다리고 있습니다/)
assert.match(waitingText, /명부에 등록된 이메일이 없어서/)
assert.match(waitingText, /공개 페이지는 로그인 없이 볼 수 있습니다/, 'it says what the person can do meanwhile')
assert.doesNotMatch(waitingText, /계정이 생성되었습니다/)

awaitingApproval = false
const createdText = await signUpAndVerify()
assert.match(createdText, /인증이 완료되어 계정이 생성되었습니다/)
assert.doesNotMatch(createdText, /운영진 확인을 기다리고 있습니다/)

assert.equal(window.sessionStorage.getItem(ATTEMPT_KEY), null, 'dropped once the account exists')

// A signup replaced elsewhere or expired: back to the form with what to do next, token dropped.
attemptGone = true
const goneText = await signUpAndVerify()
assert.match(goneText, /가입 정보를 확인하고 다시 제출해 주세요/)
assert.doesNotMatch(goneText, /인증코드 6자리/, 'the code step is gone')
assert.equal(window.sessionStorage.getItem(ATTEMPT_KEY), null)

console.log('signup awaiting-approval message contract passed')
