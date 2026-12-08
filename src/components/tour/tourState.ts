// What the site tour remembers and how it is asked to start. No React and no icons in here:
// the footer, the quick-jump dialog and the menu import this, and must not pull the tour in.

export type TourKind = 'guest' | 'member'

export const START_TOUR_EVENT = 'coms:start-tour'

export type TourSurface = 'menu' | 'club' | 'learn' | 'members' | 'tools' | 'account' | 'ask' | null
export const TOUR_SURFACE_EVENT = 'coms:tour-surface'

/** Show real controls during guidance; null releases any surface the tour opened. */
export function setTourSurface(surface: TourSurface) {
  window.dispatchEvent(new CustomEvent<TourSurface>(TOUR_SURFACE_EVENT, { detail: surface }))
}

/** Opens the tour from anywhere (footer, quick jump, mobile menu). */
export function startSiteTour() {
  window.dispatchEvent(new Event(START_TOUR_EVENT))
}

/** Something else owns the screen: a dialog, the quick-jump box, the appearance panel, the open menu. */
export function blockingUiOpen(): boolean {
  return Boolean(document.querySelector('[role="dialog"]:not([data-site-tour]), [role="alertdialog"], .coms-quick, .appearance-popover, #mobile-menu'))
}
