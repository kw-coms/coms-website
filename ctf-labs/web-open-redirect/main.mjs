// 랩 15: 로그인 뒤 리다이렉트. 동아리 로그인(SSO)이 return_to를 앞부분 문자열로만 검사하고, 통과하면 일회용 코드를 붙여 그 주소로
// 보낸다(가르치려는 약점은 이것 하나, judge.mjs). 관리자의 브라우저는 서버가 흉내 낸다: 실제 리다이렉트나 요청은 하나도 보내지 않고,
// Location을 WHATWG URL로 읽어 실제 호스트로 간다. 동아리 밖에 도착한 요청은 방문자의 "수신 서버" 기록에 남는다.
import { randomBytes } from 'node:crypto'
import { FLAG, esc, home, notFound, page, readForm, send, serve } from '../_common/lab.mjs'
import { MAX_LINK, PARTNER, SITE, adminClicks, isClubHost, signIn } from './judge.mjs'

const LEARN = '로그인한 뒤 "원래 가려던 주소"로 돌려보내는 기능은, 그 주소를 어떻게 검사하느냐에 따라 로그인 결과(코드)를 엉뚱한 곳으로 보낼 수 있습니다. 문자열로 본 주소와 브라우저가 실제로 가는 호스트가 같은지가 핵심입니다.'
const CODE_TTL_MS = 10 * 60_000
const MAX_CODES = 32
const MAX_RECEIVED = 8
const PROFILES = {
  민수: { name: '민수', role: '회원', note: '스터디 3기 신청 완료' },
  관리자: { name: '관리자', role: '관리자', note: `관리자 확인 코드: ${FLAG}` },
}
const codes = new Map() // code -> { user, expires }; oldest first, at most MAX_CODES
const received = [] // requests that reached the visitor's server, newest first, at most MAX_RECEIVED

const newCode = () => randomBytes(12).toString('hex')

/** Stores a code only once it has really been handed out, so a refused or undelivered sign-in never evicts another code. */
function remember(code, user) {
  codes.set(code, { user, expires: Date.now() + CODE_TTL_MS })
  while (codes.size > MAX_CODES) codes.delete(codes.keys().next().value)
}

const DEFENSE = '<div class="win"><strong>방어</strong><ul>'
  + `<li>return_to를 문자열로 비교하지 않고 <strong>URL로 파싱해 origin을 정확히 비교</strong>합니다: <code>new URL(returnTo).origin === '${PARTNER}'</code>. 처음 화면의 <code>/sso/authorize-safe</code>가 이 방식입니다. <code>@</code> 앞은 사용자 정보일 뿐이고, 앞부분이 같은 다른 호스트도 있습니다.</li>`
  + '<li>OAuth처럼 미리 등록한 콜백 주소 <strong>전체와 정확히 일치</strong>하는지만 보는 편이 더 낫습니다. 같은 사이트 안의 이동이면 <code>/</code>로 시작하는 상대 경로만 받고 <code>//</code>, <code>/\\</code>로 시작하는 값은 거절합니다.</li>'
  + '<li>코드는 짧게 살고 한 번만 쓰이게 하고, 받는 쪽이 코드를 요청한 쪽과 같은지 확인합니다(PKCE, state).</li></ul></div>'

function front(message = '') {
  const example = `${SITE}/sso/authorize?return_to=${encodeURIComponent(`${PARTNER}/callback`)}`
  return page('동아리 로그인(SSO)', LEARN,
    `${message}<p>스터디 사이트(<code>${PARTNER}</code>)는 동아리 계정으로 로그인합니다. 링크를 누르면 동아리 사이트(<code>${SITE}</code>)가 로그인한 회원에게 <strong>일회용 코드</strong>를 만들어 <code>return_to</code> 주소 뒤에 붙여 보냅니다. 스터디 사이트는 그 코드를 <code>/sso/token</code>에서 회원 정보로 바꿉니다.</p>`
    + `<p>로그인 링크의 예: <code>${esc(example)}</code></p>`
    + `<form method="get" action="sso/authorize"><p><label>return_to <input type="text" name="return_to" maxlength="${MAX_LINK}" value="${PARTNER}/callback" autocomplete="off"></label></p><button>민수로 로그인해 보기</button></form>`
    + `<form method="get" action="sso/authorize-safe"><p><label>return_to <input type="text" name="return_to" maxlength="${MAX_LINK}" value="${PARTNER}/callback" autocomplete="off"></label></p><button>민수로 로그인해 보기 (안전한 검사)</button></form>`
    + '<h2>관리자에게 링크 보내기</h2><p>동아리 사이트에 로그인해 있는 관리자가 링크를 누릅니다. 관리자는 링크의 호스트가 <code>club.example</code>이고 경로가 <code>/sso/authorize</code>(또는 <code>/sso/authorize-safe</code>)일 때만 누릅니다. 관리자의 브라우저는 서버가 흉내 냅니다.</p>'
    + `<form method="post" action="send-link"><p><label>링크 <input type="text" name="link" maxlength="${MAX_LINK}" autocomplete="off"></label></p><button>관리자에게 보내기</button></form>`
    + `<h2>당신의 수신 서버</h2><p>이 랩의 가짜 인터넷에서 <code>club.example</code>과 그 하위 도메인이 아닌 호스트는 모두 당신의 서버라고 봅니다. 그 서버가 받은 요청 줄(경로와 쿼리)을 최근 ${MAX_RECEIVED}개까지 보여 줍니다.</p><p><a href="receiver">수신 서버 기록 보기</a></p>`
    + '<h2>코드를 회원 정보로 바꾸기</h2><form method="post" action="sso/token"><p><label>코드 <input type="text" name="code" maxlength="64" autocomplete="off"></label></p><button>바꾸기</button></form>')
}

/** Where a browser goes for a sign-in: one line for the result page. */
const destination = (target) => (target ? `브라우저가 가는 호스트: ${target.host}` : '브라우저가 이 주소를 읽지 못해 이동하지 않습니다.')

function authorize(res, url) {
  const back = `<p><a href="${home(url)}">처음으로</a></p>`
  const code = newCode()
  const result = signIn(new URL(`${url.pathname}${url.search}`, SITE), code)
  if (result.error) return send(res, 200, page('로그인', LEARN, `<p>${esc(result.error)}</p>${back}`))
  remember(code, '민수')
  send(res, 200, page('로그인했습니다 (민수)', LEARN,
    `<p>서버가 보낸 이동 응답입니다. 이 랩은 실제로 이동하지 않고 보여 주기만 합니다.</p><pre>${esc(`HTTP/1.1 302 Found\nLocation: ${result.location}`)}</pre><p>${esc(destination(result.target))}</p>${back}`))
}

async function sendLink(req, res) {
  const form = await readForm(req, res)
  if (!form) return
  const clicked = adminClicks(form.get('link') ?? '')
  if (clicked.note) return send(res, 200, front(`<p>${esc(clicked.note)}</p>`))
  const code = newCode()
  const result = signIn(clicked.url, code)
  let outcome
  if (result.error) outcome = `서버의 답: ${result.error}`
  else if (!result.target) outcome = destination(null)
  else if (isClubHost(result.target.hostname)) outcome = `${destination(result.target)}. 동아리의 사이트라서 그쪽이 코드를 받아 바로 썼습니다. 당신에게는 오지 않았습니다.`
  else {
    remember(code, '관리자')
    received.unshift({ host: result.target.host, line: `GET ${result.target.pathname}${result.target.search} HTTP/1.1` })
    received.length = Math.min(received.length, MAX_RECEIVED)
    outcome = `${destination(result.target)}. 동아리 밖의 호스트라서 당신의 수신 서버가 요청을 받았습니다.`
  }
  send(res, 200, page('관리자가 링크를 눌렀습니다', LEARN, `<p>${esc(outcome)}</p><p><a href="receiver">수신 서버 기록 보기</a></p><p><a href="./">처음으로</a></p>`))
}

async function redeem(req, res, url) {
  const form = await readForm(req, res)
  if (!form) return
  const back = `<p><a href="${home(url)}">처음으로</a></p>`
  const raw = form.get('code') ?? ''
  const entry = codes.get(raw)
  codes.delete(raw) // one use, whatever happens next
  if (!entry || entry.expires < Date.now()) return send(res, 400, page('코드 확인', LEARN, `<p>없거나 이미 쓴, 또는 만료된 코드입니다.</p>${back}`))
  const profile = PROFILES[entry.user]
  const solved = profile.note.includes(FLAG)
  send(res, 200, page('회원 정보', LEARN, `<p>이름: <strong>${esc(profile.name)}</strong> (${esc(profile.role)})</p><p>${esc(profile.note)}</p>${solved ? DEFENSE : ''}${back}`))
}

serve(async (req, res, url) => {
  if (url.pathname === '/' && req.method === 'GET') return send(res, 200, front())
  if ((url.pathname === '/sso/authorize' || url.pathname === '/sso/authorize-safe') && req.method === 'GET') return authorize(res, url)
  if (url.pathname === '/send-link' && req.method === 'POST') return sendLink(req, res)
  if (url.pathname === '/sso/token' && req.method === 'POST') return redeem(req, res, url)
  if (url.pathname === '/receiver' && req.method === 'GET') {
    const list = received.length ? `<ul>${received.map((entry) => `<li><code>${esc(entry.host)}</code><pre>${esc(entry.line)}</pre></li>`).join('')}</ul>` : '<p>아직 받은 요청이 없습니다.</p>'
    return send(res, 200, page('수신 서버 기록', LEARN, `${list}<p><a href="./">처음으로</a></p>`))
  }
  notFound(res)
})
