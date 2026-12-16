// 랩 4: 세션 고정. 로그인이 클라이언트가 보낸 세션 번호를 그대로 쓴다(가르치려는 약점은 이것 하나).
// 이 사이트의 nginx는 랩의 쿠키를 지우므로, 세션 번호를 폼 값과 주소로 주고받습니다. 서버 쪽에서 일어나는 일은 쿠키일 때와 같습니다.
import { randomBytes } from 'node:crypto'
import { FLAG, esc, notFound, page, readForm, send, serve } from '../_common/lab.mjs'

const MAX_SESSIONS = 256
const TTL_MS = 10 * 60_000
const SID = /^[A-Za-z0-9_-]{8,64}$/
const LEARN = '로그인 전후로 세션 번호가 어떻게 바뀌는지가 핵심입니다. 이 사이트는 로그인 폼이 가져온 세션 번호를 그대로 로그인된 세션으로 씁니다.'
const ADMIN_PASSWORD = randomBytes(18).toString('base64url')
const ACCOUNTS = new Map([
  ['guest', { password: 'guest', role: '일반 회원', note: '환영합니다. 아직 작성한 메모가 없습니다.' }],
  ['admin', { password: ADMIN_PASSWORD, role: '관리자', note: `관리자 메모: ${FLAG}` }],
])
/** sid -> { username, at }. Bounded: the oldest entry goes when it is full, and an entry older than TTL_MS does not count. */
const sessions = new Map()

function start(sid, username) {
  sessions.delete(sid)
  if (sessions.size >= MAX_SESSIONS) sessions.delete(sessions.keys().next().value)
  sessions.set(sid, { username, at: Date.now() })
}

/** The login both the visitor's form and the administrator's click use. `sid` is the client's: the lab's weakness. */
function login(sid, username, password) {
  const account = ACCOUNTS.get(username)
  if (!account || account.password !== password) return null
  const used = SID.test(sid ?? '') ? sid : randomBytes(18).toString('base64url')
  start(used, username)
  return used
}

function front(sid, message = '') {
  const hidden = SID.test(sid) ? `<input type="hidden" name="sid" value="${esc(sid)}">` : ''
  return page('회원 서비스', LEARN,
    `${message}<h2>로그인</h2><form method="post" action="login">${hidden}`
    + `<p>세션 번호: <code>${esc(sid || '(로그인할 때 새로 받습니다)')}</code></p>`
    + '<p><label>아이디 <input type="text" name="username" maxlength="32" autocomplete="off"></label></p>'
    + '<p><label>비밀번호 <input type="password" name="password" maxlength="64"></label></p><button>로그인</button></form>'
    + '<p><small>연습용 계정: guest / guest</small></p>'
    + '<h2>관리자에게 로그인 링크 보내기</h2><form method="post" action="send-link">'
    + '<p>관리자가 <code>./?sid=세션번호</code> 링크로 들어와 로그인합니다.</p>'
    + '<p><label>세션 번호 <input type="text" name="sid" maxlength="64" autocomplete="off"></label></p><button>링크 보내기</button></form>'
    + '<h2>내 세션 확인</h2><form method="get" action="me"><p><label>세션 번호 <input type="text" name="sid" maxlength="64" autocomplete="off"></label></p><button>확인</button></form>')
}

const DEFENSE = '<div class="win"><strong>방어</strong><ul>'
  + '<li>로그인에 성공하면 <strong>세션 번호를 새로 만듭니다</strong>(재발급). 로그인 전에 받은 번호는 로그인 뒤에 쓸 수 없게 합니다.</li>'
  + '<li>세션 번호는 서버가 만든 무작위 값만 받고, 클라이언트가 정한 값을 세션으로 채택하지 않습니다. 주소에 세션 번호를 싣지 않습니다.</li>'
  + '<li>세션에는 만료 시간(유휴, 절대)을 두고 로그아웃하면 서버에서 지웁니다.</li></ul></div>'

serve(async (req, res, url) => {
  const now = Date.now()
  for (const [sid, session] of sessions) if (now - session.at > TTL_MS) sessions.delete(sid); else break
  if (url.pathname === '/' && req.method === 'GET') return send(res, 200, front(url.searchParams.get('sid') ?? ''))
  if (url.pathname === '/login' && req.method === 'POST') {
    const form = await readForm(req, res)
    if (!form) return
    const sid = form.get('sid') ?? ''
    const used = login(sid, form.get('username') ?? '', form.get('password') ?? '')
    if (!used) return send(res, 200, front(sid, '<p>아이디나 비밀번호가 맞지 않습니다.</p>'))
    return send(res, 200, page('로그인했습니다', LEARN, `<p>로그인했습니다. 세션 번호는 <code>${esc(used)}</code>입니다. <a href="me?sid=${encodeURIComponent(used)}">내 세션 확인</a></p>`))
  }
  if (url.pathname === '/send-link' && req.method === 'POST') {
    const form = await readForm(req, res)
    if (!form) return
    const sid = form.get('sid') ?? ''
    if (!SID.test(sid)) return send(res, 400, front('', '<p>세션 번호는 영문자·숫자·-·_ 8~64자입니다.</p>'))
    // The administrator opens ./?sid=<sid> and logs in with the form it shows, which keeps that sid.
    login(sid, 'admin', ADMIN_PASSWORD)
    return send(res, 200, page('링크를 보냈습니다', LEARN, '<p>관리자가 링크를 열고 로그인했습니다.</p><p><a href="./">처음으로</a></p>'))
  }
  if (url.pathname === '/me' && req.method === 'GET') {
    const sid = url.searchParams.get('sid') ?? ''
    const session = SID.test(sid) ? sessions.get(sid) : undefined
    if (!session) return send(res, 200, page('세션 없음', LEARN, '<p>이 세션 번호로 로그인된 사람이 없습니다.</p><p><a href="./">처음으로</a></p>'))
    const account = ACCOUNTS.get(session.username)
    const solved = account.note.includes(FLAG)
    return send(res, 200, page('내 세션', LEARN, `<p><strong>${esc(session.username)}</strong> (${esc(account.role)})</p><p>${esc(account.note)}</p>${solved ? DEFENSE : ''}<p><a href="./">처음으로</a></p>`))
  }
  notFound(res)
})
