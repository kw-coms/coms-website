// setupDom first: the settings page mounts into a real (jsdom) document.
import './setupDom.mjs'
import assert from 'node:assert/strict'
import * as nodeModule from 'node:module'
import { act, createElement, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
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
  id: 7, studentId: '2026000001', profileId: 'h3n8vw5r2c', name: '홍길동', role: 'USER', email: 'member@example.com',
  emailVerified: true, phone: '01012345678', aspiration: '열심히 하겠습니다.',
  interests: '웹,알고리즘,기타:게임', selectedFontId: null, selectedBuiltinFontKey: null,
}

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

let profileBodies = []
let editorBodies = []
let profileOverrides = {}
let passwordBodies = []
let answerPassword = () => new Response(null, { status: 204 })
let currentMember = MEMBER
globalThis.fetch = async (url, options = {}) => {
  const path = String(url)
  if (path === '/api/auth/profile') {
    const body = JSON.parse(options.body)
    profileBodies.push(body)
    return json(200, { ...currentMember, ...body })
  }
  if (path === '/api/auth/password') {
    passwordBodies.push(JSON.parse(options.body))
    return answerPassword()
  }
  if (path.startsWith('/api/notifications/preferences')) return json(200, {})
  // The settings page also holds the 프로필 꾸미기 editor, which loads the member's own profile.
  if (path === '/api/members/me/profile') {
    const body = JSON.parse(options.body)
    editorBodies.push(body)
    return json(200, { profileId: currentMember.profileId, name: currentMember.name, generation: null, mine: true, ...profileOverrides, ...body })
  }
  if (/^\/api\/members\/[^/]+\/profile$/.test(path)) {
    return json(200, {
      profileId: currentMember.profileId, name: currentMember.name, generation: null, mine: true, headline: '', bio: '',
      interests: [], links: [], color: 'blue', featuredBadges: [], badges: [],
      ctf: { solved: 0, byCategory: {}, recent: [] }, study: { chaptersDone: 0, practicesDone: 0, coursesCompleted: 0, courses: [] },
      ...profileOverrides,
    })
  }
  return json(200, [])
}

let clearSessionCalls = 0
function Harness({ member }) {
  const [user, setUser] = useState(member)
  const value = {
    user,
    permissions: [],
    setUser,
    refreshUser: async () => user,
    clearSession: () => { clearSessionCalls += 1; setUser(null) },
  }
  return createElement(
    AuthContext.Provider,
    { value },
    user ? createElement(ChangePassword, { onBack() {} }) : createElement('p', null, 'signed out'),
    createElement(ToastHost),
  )
}

async function flush() {
  for (let turn = 0; turn < 10; turn += 1) {
    await act(async () => { await new Promise((resolve) => setImmediate(resolve)) })
  }
}

async function mount(member) {
  currentMember = member
  profileBodies = []
  editorBodies = []
  passwordBodies = []
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await act(async () => { root.render(createElement(QueryClientProvider, { client }, createElement(MemoryRouter, { initialEntries: ['/settings'] }, createElement(Harness, { member })))) })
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

async function click(element) {
  assert.ok(element, 'element to click exists')
  await act(async () => { element.click() })
  await flush()
}

async function type(input, value) {
  assert.ok(input, 'input to type into exists')
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, value)
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
}

// ─── 1. 회원 정보 has no interest editor and never sends interests ────────────
// Interests are picked once, under 프로필 꾸미기. What signup stored stays on the server as it is,
// an older build's format included, so a phone or font save must not carry the field at all.
for (const interests of ['웹,알고리즘,기타:게임', '웹, 기타: 알고리즘 / 디자인']) {
  const page = await mount({ ...MEMBER, interests })
  const form = buttonByText(page.container, '회원 정보 저장').closest('form')
  assert.equal(form.querySelectorAll('button[aria-pressed]').length, 0, '회원 정보 shows no interest chips')
  assert.equal(page.container.querySelector('input[aria-label="기타 관심 분야"]'), null)
  assert.doesNotMatch(form.textContent, /관심 분야/)

  await click(buttonByText(page.container, '회원 정보 저장'))
  assert.equal(profileBodies.length, 1)
  assert.ok(!('interests' in profileBodies[0]), 'a save leaves the stored interests alone')
  await page.unmount()
}

// ─── 1b. 프로필 꾸미기 drops a featured badge the member no longer has ─────────
// The server refuses a badge that is not earned, and the lost one has no button to clear it, so
// keeping it in the draft would block every later save. Untouched, the badges stay out of the save
// (the server keeps its list and leaves the lost one out when it reads it); touched, they go without it.
{
  profileOverrides = {
    featuredBadges: ['study:web', 'ctf:1'],
    badges: [{ id: 'ctf:1', kind: 'CTF', label: 'CTF 실버' }, { id: 'community:veteran', kind: 'COMMUNITY', label: '고참' }],
  }
  const page = await mount(MEMBER)
  const editor = page.container.querySelector('form[aria-label="프로필 꾸미기"]')
  assert.ok(editor, 'the 프로필 꾸미기 editor is on the settings page')
  assert.match(editor.textContent, /대표 배지 1\/3/, 'only the badge still held counts')
  const pressed = [...editor.querySelectorAll('button[aria-pressed="true"]')].map((button) => button.textContent.trim())
  assert.deepEqual(pressed, ['CTF 실버'])

  await click(buttonByText(editor, '프로필 저장'))
  assert.equal(editorBodies.length, 1)
  assert.ok(!('featuredBadges' in editorBodies[0]), 'untouched badges are left out of the save')
  await click(buttonByText(editor, '고참'))
  await click(buttonByText(editor, '프로필 저장'))
  assert.equal(editorBodies.length, 2)
  assert.deepEqual(editorBodies[1].featuredBadges, ['ctf:1', 'community:veteran'])
  await page.unmount()
  profileOverrides = {}
}

// ─── 2. Password errors render inside the password form ──────────────────────
{
  const page = await mount(MEMBER)
  const submit = [...page.container.querySelectorAll('button[type="submit"]')].find((button) => button.textContent.trim() === '비밀번호 변경')
  const form = submit.closest('form')
  const [current, next, confirm] = form.querySelectorAll('input[type="password"]')

  // Over 72 bytes: stopped here, never sent.
  const tooLong = `Aa1!${'비밀번호'.repeat(6)}`
  await type(current, 'Current!234')
  await type(next, tooLong)
  await type(confirm, tooLong)
  await click(submit)
  assert.equal(passwordBodies.length, 0)
  let alert = form.querySelector('[role="alert"]')
  assert.match(alert?.textContent ?? '', /비밀번호가 너무 깁니다/)
  assert.equal(page.container.querySelectorAll('[role="alert"]').length, 1)

  // The server's own message, in the same place.
  answerPassword = () => json(401, { message: '현재 비밀번호가 올바르지 않습니다.' })
  await type(next, 'NewPass!234')
  await type(confirm, 'NewPass!234')
  await click(submit)
  assert.deepEqual(passwordBodies, [{ currentPassword: 'Current!234', newPassword: 'NewPass!234' }])
  alert = form.querySelector('[role="alert"]')
  assert.equal(alert?.textContent, '현재 비밀번호가 올바르지 않습니다.')
  assert.equal(clearSessionCalls, 0)

  // ─── 3. A successful change ends the session, and says so ──────────────────
  answerPassword = () => new Response(null, { status: 204 })
  await click(submit)
  assert.equal(clearSessionCalls, 1)
  assert.match(document.body.textContent, /비밀번호가 변경되었습니다\. 새 비밀번호로 다시 로그인해주세요\./)
  assert.match(page.container.textContent, /signed out/)
  await page.unmount()
}

console.log('account settings contract passed')
