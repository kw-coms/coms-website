// /lab/ (Dockerfile.frontend) and /snowdrop/ (coms-snowdrop) are separate apps that nginx serves next to this
// SPA. React Router has no route for them, so a menu entry that points there has to leave the SPA with a real page load.
export function isFullPageLink(to: unknown): to is string {
  return typeof to === 'string' && /^\/(lab|snowdrop)(\/|$)/.test(to)
}
