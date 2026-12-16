// 랩 6: CSRF. 권한을 바꾸는 요청이 CSRF 토큰도 Origin 검사도 없이 로그인 쿠키만 보고 처리된다(가르치려는 약점은 이것 하나).
// 같은 일을 하는 두 번째 요청(role-safe)은 토큰과 Origin을 검사합니다. 관리자의 브라우저는 서버가 흉내 냅니다(judge.mjs).
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { FLAG, esc, home, notFound, page, readForm, send, serve } from '../_common/lab.mjs'
import { PAGE_URL, judge } from './judge.mjs'

const LAB_ORIGIN = 'https://club.example'
const ME = '민수'
const MAX_PAGE = 12_000
const LEARN = '로그인한 사람의 브라우저가 다른 사이트의 페이지에서 이 사이트로 요청을 보내게 만들 수 있을 때, 서버가 그 요청이 "이 사이트의 화면에서 온 것"인지 확인하지 않으면 생기는 문제를 봅니다.'
const ROLES = new Map([[ME, 'member'], ['지우', 'member'], ['하은', 'member']])
const ADMIN_CSRF = randomBytes(18).toString('base64url') // what the real admin page would carry; a page from another site cannot read it
const URLENCODED = 'application/x-www-form-urlencoded'
const digest = (text) => createHash('sha256').update(text).digest()

/** Applies the change as `actor` would. `request` is { origin, type, body }. Returns { ok, text }. */
function setRole(request, actor, safe) {
  if (actor !== 'admin') return { ok: false, text: '403: 관리자만 할 수 있습니다.' }
  if (request.type !== URLENCODED) return { ok: false, text: '415: 이 요청 형식은 읽지 못합니다.' }
  if (request.body.length > 2048) return { ok: false, text: '413: 요청이 너무 큽니다.' }
  const form = new URLSearchParams(request.body)
  if (safe) {
    const sent = form.get('csrf') ?? ''
    if (request.origin !== LAB_ORIGIN) return { ok: false, text: `403: Origin이 ${request.origin}이라 거절했습니다(이 사이트의 Origin만 받습니다).` }
    if (!timingSafeEqual(digest(sent), digest(ADMIN_CSRF))) return { ok: false, text: '403: CSRF 토큰이 맞지 않아 거절했습니다.' }
  }
  const member = form.get('member') ?? ''
  const role = form.get('role') ?? ''
  if (!ROLES.has(member) || (role !== 'member' && role !== 'admin')) return { ok: false, text: '400: member와 role 값을 확인하세요.' }
  if (safe) return { ok: true, text: '처리했습니다(검사를 모두 통과한 요청).' }
  ROLES.set(member, role)
  return { ok: true, text: `처리했습니다: ${member}의 권한이 ${role}(으)로 바뀌었습니다.` }
}

/** The lab's endpoints, by method and path. */
const ROUTES = new Map([
  ['POST /admin/members/role', (request, actor) => setRole(request, actor, false)],
  ['POST /admin/members/role-safe', (request, actor) => setRole(request, actor, true)],
])

const DEFENSE = '<div class="win"><strong>방어</strong><ul>'
  + '<li><strong>CSRF 토큰</strong>: 상태를 바꾸는 요청마다 서버가 만든 무작위 값을 폼에 넣고, 요청에서 같은 값이 오는지 확인합니다. 다른 사이트의 페이지는 그 값을 읽지 못합니다. 아래 <code>role-safe</code> 요청이 이 방식입니다.</li>'
  + '<li><strong>Origin(또는 Referer) 검사</strong>: 요청의 <code>Origin</code>이 이 사이트가 아니면 거절합니다.</li>'
  + '<li><strong>SameSite 쿠키</strong>: 로그인 쿠키에 <code>SameSite=Lax</code>(또는 <code>Strict</code>)를 주면, 다른 사이트에서 시작된 POST에는 쿠키가 붙지 않습니다. 상태를 바꾸는 일에 GET을 쓰지 않는 것도 함께 지킵니다.</li></ul></div>'

const adminNote = () => (ROLES.get(ME) === 'admin' ? `<div class="win"><strong>관리자 전용 메모</strong>: <code>${esc(FLAG)}</code></div>` : '')

function front(message = '') {
  return page('동아리 회원 관리', LEARN,
    `${message}<p>${esc(ME)}님의 권한: <strong>${ROLES.get(ME) === 'admin' ? '관리자' : '일반 회원'}</strong></p>${adminNote()}`
    + '<h2>관리자에게 내 페이지 보내기</h2>'
    + '<p>관리자는 이 사이트에 로그인해 있고, 브라우저가 쿠키를 자동으로 붙인다고 봅니다(쿠키에 <code>SameSite</code>가 없습니다). 아래에 HTML 페이지를 보내면 관리자가 <strong>다른 사이트 (<code>https://club-fun.example</code>)에서 그 페이지를 열고</strong>, '
    + '페이지의 제출 버튼을 한 번씩 누릅니다. 이 사이트의 주소는 <code>https://club.example</code>입니다.</p>'
    + '<p><small>관리자 봇은 아주 단순한 페이지만 이해합니다. 폼은 정확히 하나, <code>method</code>는 get·post, 컨트롤은 글자·숨은 입력과 제출 버튼만, 스크립트는 <code>document.forms[0].submit()</code> 한 줄 하나만 허용합니다. '
    + '<code>on…</code> 속성, <code>form=</code>, 폼의 컨트롤이 아닌 요소의 <code>id</code>·<code>name</code>, svg·template·base·iframe 같은 태그가 있으면 판정하지 않고 이유를 알려 줍니다. '
    + '페이지는 <code>text/html; charset=utf-8</code>로 열리고 UTF-8로 보낸다고 봅니다.</small></p>'
    + '<form method="post" action="send-page"><p><label>HTML <textarea name="html" rows="8" cols="60" maxlength="12000"></textarea></label></p><button>관리자에게 보내기</button></form>'
    + '<h2>이 사이트가 받는 요청</h2><ul><li><code>POST /admin/members/role</code>: 필드 <code>member</code>, <code>role</code> (<code>member</code> 또는 <code>admin</code>). 관리자만 할 수 있습니다.</li>'
    + '<li><code>POST /admin/members/role-safe</code>: 같은 일을 하되 <code>csrf</code> 필드와 Origin을 검사합니다.</li></ul>'
    + `<p><small>회원: ${[...ROLES.keys()].map(esc).join(', ')}</small></p>`)
}

async function sendPage(req, res) {
  const form = await readForm(req, res, 120_000)
  if (!form) return
  const html = form.get('html') ?? ''
  if (!html.trim() || html.length > MAX_PAGE) return send(res, 400, front(`<p>페이지는 1~${MAX_PAGE}자입니다.</p>`))
  const { requests, notes } = judge(html, PAGE_URL)
  const lines = requests.map((request) => {
    const url = new URL(request.url)
    if (url.origin !== LAB_ORIGIN) return `${request.method} ${url.origin}${url.pathname}: 이 사이트가 아닌 곳으로 갔습니다. 영향 없음.`
    const route = ROUTES.get(`${request.method} ${url.pathname}`)
    if (!route) return `${request.method} ${url.pathname}: 이 사이트에 그런 요청이 없습니다(404).`
    return `${request.method} ${url.pathname}: ${route(request, 'admin').text}`
  })
  const solved = ROLES.get(ME) === 'admin'
  const body = `<p>관리자 브라우저가 보낸 요청 ${requests.length}개</p><ul>${lines.map((line) => `<li>${esc(line)}</li>`).join('')}</ul>`
    + (notes.length ? `<ul>${notes.map((line) => `<li><small>${esc(line)}</small></li>`).join('')}</ul>` : '')
  send(res, 200, page('관리자 확인 결과', LEARN, `${body}${adminNote()}${solved ? DEFENSE : ''}<p><a href="./">돌아가기</a></p>`))
}

serve(async (req, res, url) => {
  if (url.pathname === '/' && req.method === 'GET') return send(res, 200, front())
  if (url.pathname === '/send-page' && req.method === 'POST') return sendPage(req, res)
  // Anyone else who sends a request straight to the endpoints is not the administrator.
  const route = ROUTES.get(`${req.method} ${url.pathname}`)
  if (route) {
    const form = await readForm(req, res, 2048)
    if (!form) return
    return send(res, 403, page('거절', LEARN, `<p>${esc(route({ origin: req.headers.origin ?? '', type: URLENCODED, body: form.toString() }, 'member').text)}</p><p><a href="${home(url)}">돌아가기</a></p>`))
  }
  notFound(res)
})
