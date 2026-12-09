// setupDom first: the settings page mounts into a real (jsdom) document.
import './setupDom.mjs'
import assert from 'node:assert/strict'
import * as nodeModule from 'node:module'
import { act, createElement, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { AuthContext } from '../src/contexts/useAuth.ts'
import { ToastHost } from '../src/components/common/Toast.tsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const realSetTimeout = globalThis.setTimeout
globalThis.setTimeout = (...args) => {
  const timer = realSetTimeout(...args)
  timer.unref?.()
  return timer
}

// logoAssets reads import.meta.glob, which only exists under Vite: give the page a stand-in.
const LOGO_ASSETS_STUB = 'data:text/javascript,export const getLogoAsset = () => "/coms-logo.png"'
if (typeof nodeModule.registerHooks === 'function') {
  // In-thread hooks are asked first. The TypeScript loader registers its own this way on newer
  // Node versions and resolves the import itself, so a hook added with register() is never
  // consulted there — the real module loaded and the test died on import.meta.glob.
  nodeModule.registerHooks({
    resolve(specifier, context, nextResolve) {
      return /\/utils\/logoAssets(\.ts)?$/.test(specifier)
        ? { url: LOGO_ASSETS_STUB, shortCircuit: true }
        : nextResolve(specifier, context)
    },
  })
} else {
  nodeModule.register(`data:text/javascript,${encodeURIComponent(`
    export async function resolve(specifier, context, nextResolve) {
      if (/\\/utils\\/logoAssets(\\.ts)?$/.test(specifier)) {
        return { url: ${JSON.stringify(LOGO_ASSETS_STUB)}, shortCircuit: true }
      }
      return nextResolve(specifier, context)
    }
  `)}`)
}
const { default: ChangePassword } = await import('../src/pages/ChangePassword.tsx')

const MEMBER = {
  id: 7, studentId: '2026000001', name: '홍길동', role: 'USER', email: 'member@example.com',
  emailVerified: true, phone: '01012345678', aspiration: '', interests: '', selectedFontId: null, selectedBuiltinFontKey: null,
}

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

let meCalls = 0
let answerMe = () => json(200, MEMBER)
let deleteCalls = []
let answerDelete = () => new Response(null, { status: 204 })
globalThis.fetch = async (url, options = {}) => {
  const path = String(url)
  if (path === '/api/auth/me' && options.method !== 'DELETE') {
    meCalls += 1
    return answerMe()
  }
  if (path === '/api/auth/me' && options.method === 'DELETE') {
    deleteCalls.push(options)
    return answerDelete()
  }
  if (path.startsWith('/api/notifications/preferences')) return json(200, {})
  if (/^\/api\/members\/[^/]+\/profile$/.test(path)) {
    return json(200, {
      studentId: MEMBER.studentId, name: MEMBER.name, generation: null, mine: true, headline: '', bio: '',
      interests: [], links: [], color: 'blue', featuredBadges: [], badges: [],
      ctf: { solved: 0, byCategory: {}, recent: [] }, study: { chaptersDone: 0, practicesDone: 0, coursesCompleted: 0, courses: [] },
    })
  }
  return json(200, [])
}

let clearSessionCalls = 0
function Where() {
  return createElement('output', { 'data-testid': 'path' }, useLocation().pathname)
}
function Harness() {
  const [user, setUser] = useState(MEMBER)
  const value = {
    user, permissions: [], setUser, refreshUser: async () => user,
    clearSession: () => { clearSessionCalls += 1; setUser(null) },
  }
  return createElement(
    AuthContext.Provider,
    { value },
    user ? createElement(ChangePassword, { onBack() {} }) : createElement('p', null, 'signed out'),
    createElement(Where),
    createElement(ToastHost),
  )
}

async function flush() {
  for (let turn = 0; turn < 10; turn += 1) {
    await act(async () => { await new Promise((resolve) => setImmediate(resolve)) })
  }
}

async function mount() {
  deleteCalls = []
  meCalls = 0
  answerMe = () => json(200, MEMBER)
  clearSessionCalls = 0
  answerDelete = () => new Response(null, { status: 204 })
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await act(async () => { root.render(createElement(QueryClientProvider, { client }, createElement(MemoryRouter, { initialEntries: ['/settings'] }, createElement(Harness)))) })
  await flush()
  return {
    container,
    async unmount() {
      await act(async () => { root.unmount() })
      container.remove()
    },
  }
}

const buttonByText = (scope, text) => [...scope.querySelectorAll('button')].find((button) => button.textContent.trim() === text)
const dialog = () => document.body.querySelector('[role="dialog"]')

async function type(input, value) {
  assert.ok(input, 'input to type into exists')
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, value)
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
}
const passwordField = () => dialog().querySelector('input[type="password"]')

async function click(element) {
  assert.ok(element, 'element to click exists')
  await act(async () => { element.click() })
  await flush()
}

// ─── 1. The section is the last one, reachable from the section list ─────────
{
  const page = await mount()
  const link = [...page.container.querySelectorAll('a')].find((a) => a.getAttribute('href') === '#settings-withdraw')
  assert.equal(link?.textContent.trim(), '회원 탈퇴', 'the section list links to the section')
  const sections = [...page.container.querySelectorAll('details')]
  assert.equal(sections.at(-1)?.id, 'settings-withdraw', 'it is the last section')
  assert.equal(sections.at(-1).querySelector('summary').textContent.trim(), '회원 탈퇴')
  assert.match(sections.at(-1).textContent, /되돌릴 수 없습니다/)
  assert.equal(dialog(), null, 'nothing is confirmed until the member acts')
  assert.equal(deleteCalls.length, 0)
  await page.unmount()
}

// ─── 2. A refused request keeps the dialog open with the server's words, and a retry works ───
{
  const page = await mount()
  await click(buttonByText(page.container, '회원 탈퇴'))
  assert.ok(dialog(), 'the confirmation opens')
  const field = passwordField()
  assert.ok(field, 'the dialog asks for the current password')
  assert.equal(field.getAttribute('autocomplete'), 'current-password')
  assert.equal(dialog().querySelector(`label[for="${field.id}"]`)?.textContent, '현재 비밀번호', 'the field is labelled')
  assert.equal(document.activeElement, field, 'focus starts on the field')
  assert.ok(buttonByText(dialog(), '탈퇴하기').disabled, 'nothing to confirm until a password is typed')
  await click(buttonByText(dialog(), '탈퇴하기'))
  assert.equal(deleteCalls.length, 0)

  await type(field, 'Current!234')
  assert.equal(buttonByText(dialog(), '탈퇴하기').disabled, false)
  answerDelete = () => json(409, { message: '마지막 관리자는 탈퇴할 수 없습니다.' })
  await click(buttonByText(dialog(), '탈퇴하기'))
  assert.equal(deleteCalls.length, 1)
  assert.equal(deleteCalls[0].method, 'DELETE')
  assert.deepEqual(JSON.parse(deleteCalls[0].body), { currentPassword: 'Current!234' })
  assert.ok(dialog(), 'the dialog stays open')
  assert.equal(dialog().querySelector('[role="alert"]')?.textContent, '마지막 관리자는 탈퇴할 수 없습니다.')
  assert.equal(clearSessionCalls, 0, 'a failure never signs the member out')
  assert.equal(passwordField().value, 'Current!234', 'a refusal that is not about the password keeps what was typed')
  assert.equal(buttonByText(dialog(), '탈퇴하기').disabled, false, 'the member can try again')

  // A wrong password: the server's message, an emptied field, and the cursor back in it.
  answerDelete = () => json(401, { message: '현재 비밀번호가 올바르지 않습니다.' })
  await click(buttonByText(dialog(), '탈퇴하기'))
  assert.equal(deleteCalls.length, 2)
  assert.ok(dialog(), 'the dialog stays open')
  assert.equal(dialog().querySelector('[role="alert"]')?.textContent, '현재 비밀번호가 올바르지 않습니다.')
  assert.equal(passwordField().value, '', 'the wrong password is cleared')
  assert.equal(document.activeElement, passwordField(), 'and the field has focus')
  assert.equal(clearSessionCalls, 0, 'a wrong password never signs the member out')
  assert.ok(buttonByText(dialog(), '탈퇴하기').disabled, 'and the button waits for a new password')

  await type(passwordField(), 'Current!234')
  answerDelete = () => json(500, {})
  await click(buttonByText(dialog(), '탈퇴하기'))
  assert.match(dialog().querySelector('[role="alert"]')?.textContent ?? '', /서버 오류가 발생했습니다/)
  assert.equal(clearSessionCalls, 0)

  // Escape closes it and clears the old error.
  await act(async () => { dialog().dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
  assert.equal(dialog(), null)
  await click(buttonByText(page.container, '회원 탈퇴'))
  assert.equal(dialog().querySelector('[role="alert"]'), null)
  assert.equal(passwordField().value, '', 'a reopened dialog starts empty')
  await page.unmount()
}

// ─── 3. One request however fast it is clicked; success ends the session and goes home ───
{
  const page = await mount()
  let release
  answerDelete = () => new Promise((resolve) => { release = () => resolve(new Response(null, { status: 204 })) })
  await click(buttonByText(page.container, '회원 탈퇴'))
  await type(passwordField(), 'Current!234')
  const confirm = buttonByText(dialog(), '탈퇴하기')
  await act(async () => { confirm.click(); confirm.click() })
  await flush()
  assert.equal(deleteCalls.length, 1, 'a double click sends one request')
  const pending = buttonByText(dialog(), '탈퇴하는 중...')
  assert.ok(pending?.disabled, 'the confirm button is disabled while the request runs')
  assert.ok(buttonByText(dialog(), '취소').disabled, 'cancel is disabled too')
  assert.ok(passwordField().disabled, 'and so is the field')
  await click(pending)
  assert.equal(deleteCalls.length, 1)
  assert.equal(clearSessionCalls, 0, 'the session stays until the server answers')

  await act(async () => { release() })
  await flush()
  assert.equal(deleteCalls.length, 1)
  assert.equal(clearSessionCalls, 1, 'success clears the client session')
  assert.equal(page.container.querySelector('[data-testid="path"]').textContent, '/', 'and goes to the home page')
  assert.equal(dialog(), null)
  assert.match(document.body.textContent, /회원 탈퇴가 완료되었습니다/)
  await page.unmount()
}

// ─── 4. An expired access token (401 with no body) renews the session once, then resends once ───
{
  const page = await mount()
  await click(buttonByText(page.container, '회원 탈퇴'))
  await type(passwordField(), 'Current!234')
  let attempt = 0
  answerDelete = () => (attempt++ === 0 ? new Response(null, { status: 401 }) : new Response(null, { status: 204 }))
  await click(buttonByText(dialog(), '탈퇴하기'))
  assert.equal(deleteCalls.length, 2, 'renewed, then sent again')
  assert.equal(meCalls, 1, 'the session was renewed once')
  assert.deepEqual(deleteCalls.map((call) => JSON.parse(call.body)), [{ currentPassword: 'Current!234' }, { currentPassword: 'Current!234' }])
  assert.equal(clearSessionCalls, 1)
  assert.equal(page.container.querySelector('[data-testid="path"]').textContent, '/')
  await page.unmount()
}

// ─── 5. Renewal fails: no wrong-password state, the typed password stays, nothing is resent ───
{
  const page = await mount()
  await click(buttonByText(page.container, '회원 탈퇴'))
  await type(passwordField(), 'Current!234')
  answerDelete = () => new Response(null, { status: 401 })
  answerMe = () => new Response(null, { status: 401 })
  await click(buttonByText(dialog(), '탈퇴하기'))
  assert.equal(deleteCalls.length, 1, 'no resend after a failed renewal')
  assert.ok(dialog(), 'the dialog stays open')
  assert.equal(passwordField().value, 'Current!234', 'the field is not cleared')
  assert.notEqual(passwordField().getAttribute('aria-invalid'), 'true', 'and not marked wrong')
  assert.equal(clearSessionCalls, 0)
  await page.unmount()
}

// ─── 6. A wrong password (401 with the server's message) is sent exactly once ───
{
  const page = await mount()
  await click(buttonByText(page.container, '회원 탈퇴'))
  await type(passwordField(), 'Wrong!2345')
  answerDelete = () => json(401, { message: '현재 비밀번호가 올바르지 않습니다.' })
  await click(buttonByText(dialog(), '탈퇴하기'))
  assert.equal(deleteCalls.length, 1)
  assert.equal(meCalls, 0, 'no renewal for a wrong password')
  assert.equal(passwordField().value, '')
  await page.unmount()
}

console.log('account withdrawal contract passed')
