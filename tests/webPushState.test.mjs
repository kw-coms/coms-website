import assert from 'node:assert/strict'
import { test } from 'node:test'

import { resolvePushState } from '../src/services/webPush.ts'

const base = { supported: true, ios: false, standalone: false, permission: 'default', subscribed: false, ownerMatches: true }

test('a supported browser that has not been asked is off', () => {
  assert.equal(resolvePushState(base), 'off')
})

test('on needs both a granted permission and a live subscription', () => {
  assert.equal(resolvePushState({ ...base, permission: 'granted', subscribed: true }), 'on')
  assert.equal(resolvePushState({ ...base, permission: 'granted', subscribed: false }), 'off')
  assert.equal(resolvePushState({ ...base, permission: 'default', subscribed: true }), 'off')
})

test('a subscription that another member enabled never shows as on', () => {
  assert.equal(resolvePushState({ ...base, permission: 'granted', subscribed: true, ownerMatches: false }), 'off')
})

test('a blocked permission wins over a leftover subscription', () => {
  assert.equal(resolvePushState({ ...base, permission: 'denied', subscribed: true }), 'denied')
})

test('an unsupported browser says so, and iOS outside the home screen gets the install hint', () => {
  const unsupported = { ...base, supported: false, permission: 'unsupported' }
  assert.equal(resolvePushState(unsupported), 'unsupported')
  assert.equal(resolvePushState({ ...unsupported, ios: true }), 'ios-install')
  assert.equal(resolvePushState({ ...unsupported, ios: true, standalone: true }), 'unsupported')
})
