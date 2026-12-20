// The web-open-redirect lab's model of the club's sign-in redirect and of the administrator's browser. Pure functions, no
// network: the lab never sends a real redirect or request (tests/ctfWebLabOpenRedirectJudge.test.mjs).
//
// The browser follows the server's Location the way a browser does: it resolves it with the WHATWG URL parser against the
// page's URL and goes to the parsed host. The request line its destination receives is path and query; a fragment stays
// in the browser.

export const SITE = 'https://club.example'
export const PARTNER = 'https://study.club.example'
export const MAX_LINK = 500

/** The lab's weakness: the return address is checked as a string, by its first characters. */
export const weakAllows = (returnTo) => returnTo.startsWith(PARTNER)
/** The defense: parse it and compare the origin exactly (registered callback URLs compared whole are better still). */
export function safeAllows(returnTo) {
  try { return new URL(returnTo).origin === PARTNER } catch { return false }
}

/** The Location the server answers with: return_to and the one-time code, appended as the naive server does it. */
export const withCode = (returnTo, code) => `${returnTo}${returnTo.includes('?') ? '&' : '?'}code=${code}`

/** Whether a host is the club's own (club.example or a subdomain): a code that lands there never reaches the visitor. */
export const isClubHost = (hostname) => { const host = hostname.replace(/\.$/, ''); return host === 'club.example' || host.endsWith('.club.example') }

/**
 * The sign-in at `authorizeUrl` (a URL object on SITE, path /sso/authorize or /sso/authorize-safe) for a signed-in user who
 * gets `code`. Returns { error } when the server refuses return_to, else { location, target }: the Location sent and the
 * URL the browser goes to (null when the browser cannot read it or it is not http(s)).
 */
export function signIn(authorizeUrl, code) {
  const returnTo = authorizeUrl.searchParams.get('return_to') ?? ''
  const safe = authorizeUrl.pathname === '/sso/authorize-safe'
  if (!returnTo || returnTo.length > MAX_LINK) return { error: `return_to는 1~${MAX_LINK}자입니다.` }
  // A server answers with this in a header line: control characters (CR, LF, tab) are refused, not passed on.
  if (/[\x00-\x1f\x7f]/.test(returnTo)) return { error: 'return_to에 제어 문자(줄바꿈, 탭)가 있어 거절했습니다.' }
  if (!(safe ? safeAllows : weakAllows)(returnTo)) return { error: `return_to가 허용된 주소(${PARTNER})가 아니라서 로그인 뒤 이동을 거절했습니다.` }
  const location = withCode(returnTo, code)
  let target = null
  try { target = new URL(location, authorizeUrl) } catch { /* the browser cannot read it and stays on the page */ }
  if (target && target.protocol !== 'https:' && target.protocol !== 'http:') target = null
  // A host with an empty label (a..b) does not resolve: the browser goes nowhere. One trailing dot is a valid name.
  if (target && target.hostname.replace(/\.$/, '').split('.').includes('')) target = null
  return { location, target }
}

/** The administrator clicks `link` only when it is a sign-in link of the club site; the URL object, or { note } saying why not. */
export function adminClicks(link) {
  if (typeof link !== 'string' || !link || link.length > MAX_LINK) return { note: `링크는 1~${MAX_LINK}자입니다.` }
  let url
  try { url = new URL(link) } catch { return { note: '링크 형식이 올바르지 않아 관리자가 누르지 않았습니다.' } }
  if (url.origin !== SITE) return { note: `동아리 사이트(${SITE})의 링크가 아니라서 관리자가 누르지 않았습니다.` }
  if (url.pathname !== '/sso/authorize' && url.pathname !== '/sso/authorize-safe') return { note: '로그인 링크(/sso/authorize)가 아니라서 관리자가 누르지 않았습니다.' }
  return { url }
}
