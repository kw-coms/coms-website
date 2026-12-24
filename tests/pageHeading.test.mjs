import './setupDom.mjs'
import assert from 'node:assert/strict'
import { act, createElement as h } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import PageHeading from '../src/components/PageHeading.tsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const observers = []
globalThis.IntersectionObserver = class {
  targets = []
  stopped = []
  constructor(callback) { this.callback = callback; observers.push(this) }
  observe(target) { this.targets.push(target) }
  unobserve(target) { this.stopped.push(target) }
  disconnect() { this.disconnected = true }
}

// The reveal hook also watches for elements that mount later; the fake DOM has no MutationObserver.
globalThis.MutationObserver ??= class { observe() {} disconnect() {} }

for (const [path, title] of [
  ['/activities', '활동'],
  ['/notices/3', '공지 수정'],
  ['/gatherings/7', '알고리즘 스터디'],
  ['/unknown', '페이지를 찾을 수 없어요'],
]) {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const tree = (text) => h(MemoryRouter, { initialEntries: [path] }, h(PageHeading, { id: 'title' }, text))
  await act(async () => { root.render(tree(title)) })
  const heading = host.querySelector('h1')
  assert.equal(host.querySelectorAll('h1').length, 1)
  assert.equal(heading.textContent, title, 'the existing accessible title stays real text')
  assert.equal(heading.id, 'title', 'label references survive the shared wrapper')
  assert.equal(host.querySelector('.cine-hud'), null, 'no route label above the title')
  const observer = observers.at(-1)
  assert.deepEqual(observer.targets, [heading])
  observer.callback([{ target: heading, isIntersecting: false }])
  assert.equal(heading.classList.contains('is-revealed'), false)
  observer.callback([{ target: heading, isIntersecting: true }])
  assert.equal(heading.classList.contains('is-revealed'), true)
  assert.deepEqual(observer.stopped, [heading], 'a visible title is only revealed once')
  await act(async () => { root.render(tree(`${title} · 수정`)) })
  assert.equal(host.querySelectorAll('h1').length, 1)
  assert.equal(heading.textContent, `${title} · 수정`, 'dynamic titles still update')
  assert.equal(heading.classList.contains('is-revealed'), true, 'editing never hides a revealed title')
  await act(async () => { root.unmount() })
  assert.equal(observer.disconnected, true)
  host.remove()
}
delete globalThis.IntersectionObserver
console.log('page heading contract passed')
