// The web-cors lab's model of the API's CORS answer and of the administrator's browser. Pure functions, no network: the lab
// never sends a real request (tests/ctfWebLabCorsJudge.test.mjs).
//
// The browser side follows the Fetch Standard's "CORS check" for a credentialed request: the page may read the response only
// when Access-Control-Allow-Origin is exactly the request's serialized origin (never "*" with credentials) and
// Access-Control-Allow-Credentials is exactly "true". The attacker page sends a simple GET (no preflight) with
// credentials: 'include', and the API's session cookie is SameSite=None; Secure, so the browser attaches it to that request.

export const SITE = 'https://club.example'
export const API = 'https://api.club.example'
export const MAX_ORIGIN = 200

/** The lab's weakness: meant to allow club.example and its subdomains, it only checks how the Origin ends. */
export const weakAllows = (origin) => typeof origin === 'string' && origin.endsWith('club.example')
/** The defense: an exact allowlist of serialized origins. */
const ALLOWED = new Set([SITE, 'https://www.club.example'])
export const safeAllows = (origin) => ALLOWED.has(origin)

/** The CORS headers the API sends for a request with this Origin header (undefined: no Origin header). Lowercase names. */
export function corsHeaders(origin, safe = false) {
  const headers = { vary: 'Origin' }
  if (origin !== undefined && (safe ? safeAllows : weakAllows)(origin)) {
    headers['access-control-allow-origin'] = origin
    headers['access-control-allow-credentials'] = 'true'
  }
  return headers
}

/** The Fetch Standard's CORS check: { ok, why } for a response with `headers` to a request from `origin`. */
export function corsCheck(origin, credentials, headers) {
  const allowOrigin = headers['access-control-allow-origin']
  if (allowOrigin === undefined) return { ok: false, why: 'Access-Control-Allow-Origin 헤더가 없습니다.' }
  if (credentials !== 'include') {
    return allowOrigin === '*' || allowOrigin === origin ? { ok: true, why: '' } : { ok: false, why: 'Access-Control-Allow-Origin이 요청한 페이지의 출처와 다릅니다.' }
  }
  if (allowOrigin === '*') return { ok: false, why: '자격 증명을 보낸 요청에는 Access-Control-Allow-Origin: *를 쓸 수 없습니다.' }
  if (allowOrigin !== origin) return { ok: false, why: 'Access-Control-Allow-Origin이 요청한 페이지의 출처와 정확히 같지 않습니다.' }
  if (headers['access-control-allow-credentials'] !== 'true') return { ok: false, why: 'Access-Control-Allow-Credentials: true가 없습니다.' }
  return { ok: true, why: '' }
}

/** A site the visitor may register: { origin } (serialized, as a browser sends it), or { error }. */
export function registerable(text) {
  if (typeof text !== 'string' || !text || text.length > MAX_ORIGIN) return { error: `주소는 1~${MAX_ORIGIN}자입니다.` }
  let url
  try { url = new URL(text) } catch { return { error: '주소 형식이 올바르지 않습니다.' } }
  if (url.protocol !== 'https:') return { error: 'https 주소만 등록할 수 있습니다.' }
  if (url.username || url.password) return { error: '주소에 계정 정보를 넣을 수 없습니다.' }
  const host = url.hostname.replace(/\.$/, '')
  if (host === 'club.example' || host.endsWith('.club.example')) return { error: '동아리가 가진 도메인(club.example과 그 하위 도메인)에는 당신의 페이지를 올릴 수 없습니다.' }
  return { origin: url.origin }
}

/**
 * The administrator opens the page at `origin`; its script fetches API/api/me with credentials: 'include' and posts what it
 * read to its own server. Returns { headers, ok, why }: whether the browser let the page read the administrator's answer.
 */
export function adminVisit(origin, safe = false) {
  const headers = corsHeaders(origin, safe)
  return { headers, ...corsCheck(origin, 'include', headers) }
}
