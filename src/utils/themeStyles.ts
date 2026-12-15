import type { AppearanceTheme } from './themeColors'

// Each non-standard preset keeps its CSS in its own file (styles/themes/<theme>.css), so the
// default look never downloads it. Callers load the file first and set <html data-appearance-theme>
// only afterwards, so the page never paints half-styled. The <link> goes right after the entry
// stylesheet: a runtime switch then has the same cascade order as a fresh load.
const urls: Partial<Record<AppearanceTheme, () => Promise<{ default: string }>>> = {
  terminal: () => import('../styles/themes/terminal.css?url'),
  retro: () => import('../styles/themes/retro.css?url'),
  blueprint: () => import('../styles/themes/blueprint.css?url'),
  room403: () => import('../styles/themes/room403.css?url'),
  folio: () => import('../styles/themes/folio.css?url'),
}

const LOAD_TIMEOUT_MS = 3000

/** The preset the first render actually used, and whether it is a stand-in for a stored preset whose CSS did not load. */
export const startupTheme: { theme: AppearanceTheme; degraded: boolean } = { theme: 'standard', degraded: false }

function addLink(href: string): Promise<boolean> {
  return new Promise((resolve) => {
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = href
    link.onload = () => resolve(true)
    link.onerror = () => {
      link.remove()
      resolve(false)
    }
    const entry = document.head.querySelector('link[rel="stylesheet"]')
    if (entry) entry.after(link)
    else document.head.append(link)
  })
}

const loaded = new Map<AppearanceTheme, Promise<boolean>>()

/** Resolves true once the preset's CSS is in the page; false when it failed or took longer than 3 s. Never rejects. */
export function loadThemeStyles(theme: AppearanceTheme): Promise<boolean> {
  const load = urls[theme]
  if (!load) return Promise.resolve(true)
  let pending = loaded.get(theme)
  if (!pending) {
    pending = Promise.race([
      // The dev server answers a bare .css URL with a JS module; ?direct is the stylesheet itself.
      load().then((module) => addLink(import.meta.env.DEV ? `${module.default}?direct` : module.default), () => false),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), LOAD_TIMEOUT_MS)),
    ]).then((ok) => {
      if (!ok) loaded.delete(theme)
      return ok
    })
    loaded.set(theme, pending)
  }
  return pending
}
