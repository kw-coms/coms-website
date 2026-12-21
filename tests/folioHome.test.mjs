import './setupDom.mjs'

import assert from 'node:assert/strict'
import * as nodeModule from 'node:module'
import { act, createElement as h } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
nodeModule.registerHooks({
  resolve(specifier, context, nextResolve) {
    return specifier.endsWith('.css')
      ? { url: 'data:text/javascript,export {}', shortCircuit: true }
      : nextResolve(specifier, context)
  },
})
const { default: FolioHome } = await import('../src/pages/home/FolioHome.tsx')
const { defaultSiteSettings } = await import('../src/services/siteSettingsApi.ts')
window.matchMedia = () => Object.assign(new window.EventTarget(), { matches: false })

// A notice with an empty date and an album with a garbage date: the page still renders, minus those dates.
const answers = {
  '/api/notices': [{ id: 1, title: '날짜 없는 공지', createdAt: '' }, { id: 2, title: '두번째', createdAt: 'not-a-date' }],
  '/api/albums': [{ id: 3, title: '날짜 이상한 앨범', publicAlbum: true, coverPhotoId: 9, photoCount: 2, createdAt: 'garbage', eventDate: 'garbage' }],
}
globalThis.fetch = async (url) => {
  const path = new URL(String(url), 'https://coms.kw.ac.kr').pathname
  return new Response(JSON.stringify(answers[path] ?? []), { status: 200, headers: { 'Content-Type': 'application/json' } })
}

const host = document.createElement('div')
document.body.append(host)
const root = createRoot(host)
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
const errors = []
const original = console.error
console.error = (...args) => { errors.push(args.map(String).join(' ')); original(...args) }

await act(async () => {
  root.render(h(QueryClientProvider, { client }, h(MemoryRouter, null, h(FolioHome, {
    member: false,
    settings: defaultSiteSettings,
    activity: null,
    recentActivity: { title: '지난 활동', date: 'garbage' },
  }))))
})
await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)) })

const text = host.textContent
assert.ok(host.querySelector('h1'), 'the home heading renders')
assert.ok(host.querySelector('a[href="/recruit"]'), 'the main apply action renders')
assert.ok(host.querySelector('a[href="/activities"]'), 'the activities action renders')
assert.ok(text.includes('날짜 없는 공지'), 'the notice still shows without its date')
assert.ok(text.includes('지난 활동'), 'the recent activity still shows with a garbage date')
assert.ok(!text.includes('Invalid'), 'no "Invalid Date" text')
assert.equal(errors.filter((line) => /RangeError|boundary/i.test(line)).length, 0, 'no render error')

// The site layout setting decides which block leads; the album above gives the photos block something to show.
const { setSiteLayout } = await import('../src/utils/siteLayout.ts')
globalThis.Event = window.Event // setSiteLayout announces the change with a DOM event; Node's own Event is not one this window accepts
const order = () => [...host.querySelectorAll('#about, #learn, #photos')].map((section) => section.id)
assert.deepEqual(order(), ['about', 'learn', 'photos'], 'intro: the club intro leads')
await act(async () => setSiteLayout('learn'))
assert.deepEqual(order(), ['learn', 'about', 'photos'], 'learn: 배움 leads')
await act(async () => setSiteLayout('works'))
assert.deepEqual(order(), ['photos', 'about', 'learn'], 'works: the photos lead')
await act(async () => setSiteLayout('intro'))

await act(async () => root.unmount())
console.log('folio home date and layout order tests passed')
process.exit(0) // the query client keeps its gc timers alive
