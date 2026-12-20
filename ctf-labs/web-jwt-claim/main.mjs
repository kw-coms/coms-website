// 랩 9: 토큰 안의 claim. 출입증 토큰(JWT)은 HS256으로 올바르게 서명하고 검사하지만, payload에 키오스크 점검 코드를 넣는다
// (가르치려는 약점은 이것 하나). 서명은 내용을 바꾸지 못하게 할 뿐 숨기지 않는다. payload는 Base64URL이라 토큰을 가진 사람은 누구나 읽는다.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { sign, verify } from '../_common/jwt.mjs'
import { FLAG, esc, home, notFound, page, readForm, send, serve } from '../_common/lab.mjs'

const ME = '민수'
const ROOM = 'B103'
const TTL = 3600
const KEY = randomBytes(32) // the signing key: per instance, never shown
const MASTER_CODE = randomBytes(9).toString('base64url') // the kiosk's maintenance code
const LEARN = '서명된 토큰(JWT)은 내용이 바뀌지 않았다는 것만 보장합니다. 토큰 안에 적힌 값이 다른 사람에게 보이지 않는다는 뜻은 아닙니다. 토큰에 무엇을 실어도 되는지를 봅니다.'
const digest = (text) => createHash('sha256').update(text).digest()

// The lab's weakness: the offline kiosk has no database, so the server puts the kiosk's maintenance code into every pass.
function issuePass() {
  const now = Math.floor(Date.now() / 1000)
  return sign({ sub: ME, room: ROOM, iat: now, exp: now + TTL, kiosk: { mode: 'offline', master_code: MASTER_CODE } }, KEY)
}

const DEFENSE = '<div class="win"><strong>방어</strong><ul>'
  + '<li>토큰에 <strong>비밀을 넣지 않습니다</strong>. 서명된 JWT(JWS)의 payload는 Base64URL로 적었을 뿐 암호화가 아니어서, 토큰을 받은 사람, 로그, 브라우저 확장 모두 읽습니다.</li>'
  + '<li>내용을 숨겨야 하면 토큰에는 무작위 번호만 주고 내용은 <strong>서버 쪽 세션</strong>에 두거나, 암호화된 토큰(<strong>JWE</strong>)을 씁니다.</li>'
  + '<li>점검 코드 같은 운영 비밀은 기기에 따로 두고, 사용자에게 주는 자료(토큰, 화면, 응답)에 싣지 않습니다.</li></ul></div>'

function front(message = '') {
  return page('동아리방 출입증', LEARN,
    `${message}<p>동아리방 문 앞의 키오스크는 서버에 연결되지 않습니다(오프라인). 그래서 서버가 서명한 <strong>출입증 토큰(JWT, HS256)</strong>만 보고 문을 엽니다. 서명 키는 서버만 압니다.</p>`
    + `<h2>출입증 받기</h2><form method="post" action="pass"><p>${esc(ME)}님의 출입증을 새로 받습니다(1시간 동안 유효).</p><button>출입증 받기</button></form>`
    + '<h2>출입증 확인</h2><form method="get" action="check"><p><label>토큰 <input type="text" name="token" maxlength="2048" autocomplete="off"></label></p><button>확인</button></form>'
    + '<h2>키오스크 점검 모드</h2><form method="post" action="kiosk/maintenance"><p><label>점검 코드 <input type="text" name="code" maxlength="64" autocomplete="off"></label></p><button>점검 모드 열기</button></form>'
    + '<p><small>점검 모드는 키오스크를 설치한 운영진만 씁니다.</small></p>')
}

async function maintenance(req, res, url) {
  const form = await readForm(req, res)
  if (!form) return
  const code = form.get('code') ?? ''
  if (!timingSafeEqual(digest(code), digest(MASTER_CODE))) {
    return send(res, 403, page('점검 모드', LEARN, `<p>점검 코드가 맞지 않습니다.</p><p><a href="${home(url)}">처음으로</a></p>`))
  }
  send(res, 200, page('키오스크 점검 모드', LEARN,
    `<div class="win"><strong>점검 화면</strong>: 키오스크 관리자 확인 코드 <code>${esc(FLAG)}</code></div>${DEFENSE}<p><a href="${home(url)}">처음으로</a></p>`))
}

serve(async (req, res, url) => {
  if (url.pathname === '/' && req.method === 'GET') return send(res, 200, front())
  if (url.pathname === '/pass' && req.method === 'POST') {
    if (!(await readForm(req, res))) return
    const token = issuePass()
    return send(res, 200, page('출입증을 받았습니다', LEARN,
      `<p>${esc(ME)}님의 출입증 토큰입니다. 키오스크에 이 토큰을 보여 주면 ${ROOM} 문이 열립니다.</p><pre>${esc(token)}</pre>`
      + `<p><a href="check?token=${encodeURIComponent(token)}">이 출입증 확인하기</a></p><p><a href="./">처음으로</a></p>`))
  }
  if (url.pathname === '/check' && req.method === 'GET') {
    const pass = verify(url.searchParams.get('token') ?? '', KEY)
    if (!pass) return send(res, 200, front('<p>출입증이 올바르지 않거나 만료되었습니다(서명과 만료 시각을 확인합니다).</p>'))
    return send(res, 200, page('출입증 확인', LEARN,
      `<p>유효한 출입증입니다: <strong>${esc(pass.sub)}</strong>님, ${esc(pass.room)}호, ${esc(new Date(pass.exp * 1000).toISOString())}까지.</p><p><a href="./">처음으로</a></p>`))
  }
  if (url.pathname === '/kiosk/maintenance' && req.method === 'POST') return maintenance(req, res, url)
  notFound(res)
})
