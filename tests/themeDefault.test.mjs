import './setupDom.mjs'

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { THEME_MODE_KEY, getStoredThemeMode } from '../src/utils/themeColors.ts'

// ─── light is the default look ────────────────────────────────────────────────
window.localStorage.clear()
assert.equal(getStoredThemeMode(), 'light', 'a visitor with no stored choice gets the light theme')

// The first storage key was written on every first visit with whatever the OS preferred, so
// it cannot tell a deliberate choice from that default. It must not bring dark back.
window.localStorage.setItem('kwcoms-theme-mode', 'dark')
assert.notEqual(THEME_MODE_KEY, 'kwcoms-theme-mode')
assert.equal(getStoredThemeMode(), 'light')

// ─── an explicit choice is kept ──────────────────────────────────────────────
window.localStorage.setItem(THEME_MODE_KEY, 'light')
assert.equal(getStoredThemeMode(), 'light')
window.localStorage.setItem(THEME_MODE_KEY, 'dark')
assert.equal(getStoredThemeMode(), 'dark')
window.localStorage.setItem(THEME_MODE_KEY, 'sepia')
assert.equal(getStoredThemeMode(), 'light', 'an unknown value falls back to the default')

// ─── the page ships in the same state, so the first paint is not a dark flash ─
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
assert.match(html, /<html lang="ko" data-theme-mode="light">/)
assert.match(html, /<meta name="theme-color" content="#f5f9ff" \/>/)
const manifest = JSON.parse(readFileSync(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8'))
assert.equal(manifest.background_color, '#f5f9ff')
assert.equal(manifest.theme_color, '#f5f9ff')

console.log('theme default contract passed')
