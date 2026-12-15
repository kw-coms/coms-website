import type { AppearanceTheme } from './themeColors'

// Each non-standard preset keeps its CSS in its own chunk (styles/themes/<theme>.css), so the
// default look never downloads it. Callers load the chunk first and set <html data-appearance-theme>
// only afterwards, so the page never paints half-styled.
const loaders: Partial<Record<AppearanceTheme, () => Promise<unknown>>> = {
  terminal: () => import('../styles/themes/terminal.css'),
  retro: () => import('../styles/themes/retro.css'),
  blueprint: () => import('../styles/themes/blueprint.css'),
  room403: () => import('../styles/themes/room403.css'),
  folio: () => import('../styles/themes/folio.css'),
}

const loaded = new Map<AppearanceTheme, Promise<void>>()

/** Resolves once the preset's CSS is in the page. Never rejects: a failed load still lets the caller apply the preset. */
export function loadThemeStyles(theme: AppearanceTheme): Promise<void> {
  const load = loaders[theme]
  if (!load) return Promise.resolve()
  let pending = loaded.get(theme)
  if (!pending) {
    pending = load().then(
      () => undefined,
      () => {
        loaded.delete(theme)
      },
    )
    loaded.set(theme, pending)
  }
  return pending
}
