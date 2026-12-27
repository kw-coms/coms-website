import { lazy, type ComponentType, type LazyExoticComponent } from 'react'
import type { AppearanceTheme } from '../../../utils/themeColors'

// Theme value -> its scroll home (the `scenes` layout). Adding a theme is one line here plus the theme's own files
// (src/pages/home/themes/<theme>/ and src/styles/theme-<theme>-scroll.css). Themes not listed render the shared scenes home.
// Every home takes the props of FolioScroll: member, settings, activity, recentActivity.
export type ScrollHome = LazyExoticComponent<ComponentType<any>>

export const SCROLL_HOMES: Partial<Record<AppearanceTheme, ScrollHome>> = {
  cms: lazy(() => import('./cms/CmsScroll')),
  folio: lazy(() => import('./folio/FolioScroll')),
  terminal: lazy(() => import('./terminal/TerminalScroll')),
  retro: lazy(() => import('./retro/RetroScroll')),
  blueprint: lazy(() => import('./blueprint/BlueprintScroll')),
  room403: lazy(() => import('./room403/Room403Scroll')),
}

// Theme value -> its one-screen home (the `compact` layout). Themes not listed render the shared CompactHome.
// On top of the props above it takes latestNotice.
export const COMPACT_HOMES: Partial<Record<AppearanceTheme, ScrollHome>> = {
  cms: lazy(() => import('./cms/CmsHome')),
  retro: lazy(() => import('./retro/RetroHome')),
  terminal: lazy(() => import('./terminal/TerminalHome')),
  blueprint: lazy(() => import('./blueprint/BlueprintHome')),
}
