import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pwaOptions } from '../vite.config.js'

// CTF live labs are deliberately vulnerable pages from their own container (sandbox CSP). A PWA member's
// service worker must hand every lab navigation to the network instead of the SPA shell, while the CTF hub
// pages under /ctf stay SPA routes.
test('CTF lab navigations bypass the service worker app shell; CTF hub routes keep it', () => {
  const denylist = pwaOptions.workbox.navigateFallbackDenylist
  // workbox matches pathname + search, so a query right after the prefix must still be caught.
  for (const path of ['/ctf-lab', '/ctf-lab?from=ctf', '/ctf-lab/', '/lab?from=study', '/lab', '/lab/', '/ctf-lab/i/abcdef0123456789/', '/ctf-lab/i/abcdef0123456789/login?next=%2F']) {
    assert.ok(denylist.some((pattern) => pattern.test(path)), `${path} must reach the lab`)
  }
  for (const path of ['/ctf', '/ctf/', '/ctf/web-public-card', '/ctf-labs', '/ctf-laboratory']) {
    assert.ok(!denylist.some((pattern) => pattern.test(path)), `${path} stays an SPA route`)
  }
})

test('the party games bypass the app shell too', () => {
  const denylist = pwaOptions.workbox.navigateFallbackDenylist
  for (const path of ['/party', '/party/', '/party/?again=1']) assert.ok(denylist.some((pattern) => pattern.test(path)), path)
  assert.ok(!denylist.some((pattern) => pattern.test('/partys')))
})

test('the rolling paper (docs/rolling-paper.md) bypasses the app shell too', () => {
  const denylist = pwaOptions.workbox.navigateFallbackDenylist
  for (const path of ['/snowdrop', '/snowdrop/', '/snowdrop/?from=menu']) assert.ok(denylist.some((pattern) => pattern.test(path)), path)
  assert.ok(!denylist.some((pattern) => pattern.test('/snowdrops')))
})
