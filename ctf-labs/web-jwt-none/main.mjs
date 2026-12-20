// 랩 12: 서명을 건너뛴 토큰 검사. 로그인 토큰(JWT)의 검사 방법을 토큰 header의 alg에서 읽어, alg가 none이면 서명을 보지 않는다
// (가르치려는 약점은 이것 하나, logic.mjs). 서명 키, 로그인, 만료 확인은 올바르다. 안전한 관리자 화면은 HS256을 서버가 고정한다.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { sign, verify } from '../_common/jwt.mjs'
import { FLAG, esc, home, notFound, page, readForm, send, serve } from '../_common/lab.mjs'
import { headerTrustingVerify } from './logic.mjs'

const KEY = randomBytes(32)
const TTL = 3600
const MAX_FIELD = 64
const LEARN = '토큰(JWT)의 서명을 어떻게 검사할지를 누가 정하는지가 핵심입니다. 이 서비스는 토큰의 header에 적힌 알고리즘(alg)대로 검사합니다.'
const digest = (text) => createHash('sha256').update(text).digest()
// The accounts: the guest password is public, the administrator's is random per instance.
const USERS = new Map([['guest', { password: 'guest', role: 'member' }], ['admin', { password: randomBytes(18).toString('base64url'), role: 'admin' }]])

const DEFENSE = '<div class="win"><strong>방어</strong><ul>'
  + '<li>검사할 알고리즘은 <strong>서버가 정합니다</strong>(예: HS256 하나). 토큰의 <code>alg</code>는 검사 방법을 고르는 데 쓰지 않고, 기대한 값과 다르면 거절합니다. 처음 화면의 <code>안전한 관리자 화면</code>이 이 방식입니다.</li>'
  + '<li><code>none</code>(서명 없는 토큰)은 받지 않습니다. 라이브러리를 쓸 때도 허용 알고리즘 목록을 명시합니다(<code>algorithms: [\'HS256\']</code>).</li>'
  + '<li>서명 키는 충분히 길고 무작위여야 하고, 만료(<code>exp</code>)와 발급자 같은 claim도 함께 확인합니다.</li></ul></div>'

function front(message = '') {
  return page('동아리 관리 페이지 로그인', LEARN,
    `${message}<form method="post" action="login"><p><label>아이디 <input type="text" name="username" maxlength="${MAX_FIELD}" autocomplete="off"></label></p>`
    + `<p><label>비밀번호 <input type="password" name="password" maxlength="${MAX_FIELD}"></label></p><button>로그인</button></form><p><small>연습용 계정: guest / guest</small></p>`
    + '<h2>토큰으로 들어가기</h2><p>로그인하면 서명된 토큰(JWT)을 받습니다. 아래 화면은 토큰을 <code>token</code> 값으로 받습니다.</p>'
    + '<form method="get" action="me"><p><label>토큰 <input type="text" name="token" maxlength="2048" autocomplete="off"></label></p><button>내 정보</button></form>'
    + '<form method="get" action="admin"><p><label>토큰 <input type="text" name="token" maxlength="2048" autocomplete="off"></label></p><button>관리자 화면</button></form>'
    + '<form method="get" action="safe/admin"><p><label>토큰 <input type="text" name="token" maxlength="2048" autocomplete="off"></label></p><button>안전한 관리자 화면</button></form>')
}

async function login(req, res) {
  const form = await readForm(req, res)
  if (!form) return
  const username = form.get('username') ?? ''
  const password = form.get('password') ?? ''
  const user = USERS.get(username)
  if (username.length > MAX_FIELD || !user || !timingSafeEqual(digest(password), digest(user.password))) return send(res, 401, front('<p>아이디나 비밀번호가 맞지 않습니다.</p>'))
  const now = Math.floor(Date.now() / 1000)
  const token = sign({ sub: username, role: user.role, iat: now, exp: now + TTL }, KEY)
  const link = encodeURIComponent(token)
  send(res, 200, page('로그인했습니다', LEARN,
    `<p><strong>${esc(username)}</strong>님의 토큰(1시간 동안 유효)입니다.</p><pre>${esc(token)}</pre>`
    + `<ul><li><a href="me?token=${link}">내 정보</a></li><li><a href="admin?token=${link}">관리자 화면</a></li></ul><p><a href="./">처음으로</a></p>`))
}

/** The administrator page; `safe` checks with the server's fixed algorithm instead of the token's header. */
function admin(res, url, safe) {
  const back = `<p><a href="${home(url)}">처음으로</a></p>`
  const claims = (safe ? verify : headerTrustingVerify)(url.searchParams.get('token') ?? '', KEY)
  if (!claims) return send(res, 401, page('관리자 화면', LEARN, `<p>토큰이 올바르지 않거나 만료되었습니다.</p>${back}`))
  if (claims.role !== 'admin') return send(res, 403, page('관리자 화면', LEARN, `<p>${esc(claimText(claims.sub))}님은 관리자가 아닙니다(role: ${esc(claimText(claims.role))}).</p>${back}`))
  send(res, 200, page('관리자 화면', LEARN, `<div class="win"><strong>관리자 메모</strong>: <code>${esc(FLAG)}</code></div>${DEFENSE}${back}`))
}

/** A claim as text. An unverified payload is any JSON, and String() throws on an object whose toString is not a function. */
const claimText = (value) => (typeof value === 'string' ? value : JSON.stringify(value) ?? String(value))

serve(async (req, res, url) => {
  if (url.pathname === '/login' && req.method === 'POST') return login(req, res)
  if (req.method !== 'GET') return notFound(res)
  if (url.pathname === '/') return send(res, 200, front())
  if (url.pathname === '/me') {
    const claims = headerTrustingVerify(url.searchParams.get('token') ?? '', KEY)
    if (!claims) return send(res, 401, front('<p>토큰이 올바르지 않거나 만료되었습니다.</p>'))
    return send(res, 200, page('내 정보', LEARN, `<p>아이디: <strong>${esc(claimText(claims.sub))}</strong></p><p>권한(role): ${esc(claimText(claims.role))}</p><p><a href="./">처음으로</a></p>`))
  }
  if (url.pathname === '/admin') return admin(res, url, false)
  if (url.pathname === '/safe/admin') return admin(res, url, true)
  notFound(res)
})
