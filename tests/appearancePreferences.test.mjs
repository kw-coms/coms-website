import './setupDom.mjs'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as preferences from '../src/utils/themeColors.ts'

assert.equal(typeof preferences.getStoredIntroStyle, 'function', 'intro choice needs a validated stored preference')
assert.equal(typeof preferences.getStoredAccentStrength, 'function')
window.localStorage.clear()
assert.equal(preferences.getStoredIntroStyle(), 'off')
assert.equal(preferences.getStoredAccentStrength(), 'standard')
assert.equal(preferences.getStoredAppearanceTheme(), 'standard')

// The structural layer is a second switch: folio turns it on, the other five leave it off.
assert.deepEqual(preferences.APPEARANCE_THEMES.map(({ value }) => value), ['standard', 'terminal', 'retro', 'blueprint', 'room403', 'folio'])
for (const { value } of preferences.APPEARANCE_THEMES) assert.equal(preferences.appearanceLayoutOf(value), value === 'folio' ? 'aligned' : null)
{
  const root = document.createElement('html')
  preferences.applyAppearanceTheme(root, 'folio')
  assert.equal(root.dataset.appearanceTheme, 'folio')
  assert.equal(root.dataset.appearanceLayout, 'aligned')
  preferences.applyAppearanceTheme(root, 'terminal')
  assert.equal(root.dataset.appearanceTheme, 'terminal')
  assert.equal(root.dataset.appearanceLayout, undefined)
}

for (const { value, lightAccent, darkAccent } of preferences.APPEARANCE_THEMES) {
  window.localStorage.setItem(preferences.APPEARANCE_THEME_KEY, value)
  assert.equal(preferences.getStoredAppearanceTheme(), value)
  assert.equal(preferences.getAppearanceAccent(value, 'light'), lightAccent)
  assert.equal(preferences.getAppearanceAccent(value, 'dark'), darkAccent)
}
window.localStorage.setItem(preferences.APPEARANCE_THEME_KEY, 'unknown')
assert.equal(preferences.getStoredAppearanceTheme(), 'standard')
window.localStorage.setItem(preferences.ACCENT_COLOR_KEY, '#8c4')
preferences.storeAppearanceAccent('terminal', '#259557')
assert.deepEqual(preferences.getStoredAppearanceAccents(), { standard: '#88cc44', terminal: '#259557' })
preferences.storeAppearanceAccent('terminal', undefined)
assert.deepEqual(preferences.getStoredAppearanceAccents(), { standard: '#88cc44' })

for (const style of ['cinematic', 'legacy', 'off']) {
  window.localStorage.setItem(preferences.INTRO_STYLE_KEY, style)
  assert.equal(preferences.getStoredIntroStyle(), style)
}
for (const strength of ['standard', 'vivid']) {
  window.localStorage.setItem(preferences.ACCENT_STRENGTH_KEY, strength)
  assert.equal(preferences.getStoredAccentStrength(), strength)
}
window.localStorage.setItem(preferences.INTRO_STYLE_KEY, 'unknown')
window.localStorage.setItem(preferences.ACCENT_STRENGTH_KEY, 'unknown')
assert.equal(preferences.getStoredIntroStyle(), 'off')
assert.equal(preferences.getStoredAccentStrength(), 'standard')

const storage = Object.getOwnPropertyDescriptor(window, 'localStorage')
Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new Error('blocked') } })
try {
  assert.equal(preferences.getStoredIntroStyle(), 'off')
  assert.equal(preferences.getStoredAccentStrength(), 'standard')
  assert.equal(preferences.getStoredAppearanceTheme(), 'standard')
  assert.deepEqual(preferences.getStoredAppearanceAccents(), {})
  assert.doesNotThrow(() => preferences.storeValue(preferences.INTRO_STYLE_KEY, 'legacy'))
} finally {
  Object.defineProperty(window, 'localStorage', storage)
}

const standard = preferences.getAccentTokens('#0071e3', 'dark', 'standard')
assert.deepEqual(standard, {
  '--app-accent': '#0071e3',
  '--app-accent-hover': '#2485e7',
  '--app-accent-on': '#ffffff',
  '--app-accent-hover-on': '#000000',
  '--app-accent-soft': '#122b46',
  '--app-accent-text': '#4799eb',
  '--app-accent-border': 'color-mix(in srgb, #0071e3 42%, transparent)',
})
const vivid = preferences.getAccentTokens('#0071e3', 'dark', 'vivid')
assert.equal(vivid['--app-accent-soft'], '#0e3a69', 'vivid adds a stronger color tint')
assert.equal(vivid['--app-accent-border'], 'color-mix(in srgb, #0071e3 74%, transparent)')
assert.equal(preferences.getAccentTokens('invalid', 'dark', 'vivid')['--app-accent'], preferences.DEFAULT_ACCENT)

// Check the resulting foreground against the page surfaces, independently of the mixing implementation.
const luminance = (hex) => {
  const rgb = hex.slice(1).match(/../g).map((part) => parseInt(part, 16) / 255)
  const linear = rgb.map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722
}
for (const theme of ['light', 'dark']) {
  for (const accent of ['#000000', '#ffffff', '#ffff00', '#0071e3', '#ff00ff', '#808080']) {
    const tokens = preferences.getAccentTokens(accent, theme, 'vivid')
    const text = tokens['--app-accent-text']
    const values = [luminance(text), luminance(theme === 'dark' ? '#17191f' : '#ffffff')].sort((a, b) => b - a)
    assert.ok((values[0] + 0.05) / (values[1] + 0.05) >= 4.5, `${theme}/${accent}: vivid accent text remains readable`)
    for (const background of ['--app-accent', '--app-accent-hover']) {
      const contrast = [luminance(tokens[background]), luminance(tokens[`${background}-on`])].sort((a, b) => b - a)
      assert.ok((contrast[0] + 0.05) / (contrast[1] + 0.05) >= 4.5, `${theme}/${accent}: ${background} label remains readable`)
    }
  }
}
for (const mode of ['light', 'dark']) {
  for (const strength of ['standard', 'vivid']) {
    for (const accent of ['#000000', '#ffffff', '#ffff00', '#0000ff', '#ff00ff', '#808080']) {
      const surface = mode === 'dark' ? '#344957' : '#d6dce4'
      const tokens = preferences.getAccentTokens(accent, mode, strength, [surface])
      for (const background of [tokens['--app-accent-soft'], surface]) {
        const [lighter, darker] = [luminance(tokens['--app-accent-text']), luminance(background)].sort((a, b) => b - a)
        assert.ok((lighter + 0.05) / (darker + 0.05) >= 4.5, `${mode}/${strength}/${accent}: contrast on ${background}`)
      }
    }
  }
}
const buildConfig = readFileSync(new URL('../vite.config.js', import.meta.url), 'utf8')
assert.ok(buildConfig.includes('**/LegacyIntroCanvas-*.js'), 'the optional canvas must stay out of the service worker install precache')
console.log('appearance preference contracts passed')

// An unreachable surface must terminate and fall back to the extreme with more contrast.
assert.equal(preferences.getAccentTokens('#808080', 'dark', 'standard', ['#ffffff'])['--app-accent-text'], '#000000')
assert.equal(preferences.getAccentTokens('#808080', 'light', 'standard', ['#000000'])['--app-accent-text'], '#ffffff')
assert.ok(preferences.getAccentTokens('#808080', 'dark', 'standard', ['color-mix(in srgb, red 50%, blue)', 'var(--x)'])['--app-accent-text'])
