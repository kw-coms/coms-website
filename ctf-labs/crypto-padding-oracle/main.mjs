// 랩 A: 패딩 응답 차이. 복호화 결과가 "성공 / 패딩 오류 / 형식 오류"로 구분되어 보인다(가르치려는 약점은 이것 하나).
// 인스턴스가 뜰 때 만든 무작위 키로 암호화한 티켓에 플래그가 들어 있고, 키는 밖으로 나가지 않는다. 질의 수는 이 랩 안에서 센다.
import { randomBytes } from 'node:crypto'
import { capLine, capMessage, makeCap } from '../_common/caps.mjs'
import { FLAG, esc, home, notFound, page, readForm, send, serve } from '../_common/lab.mjs'
import { MAX_BATCH, checkTicket, makeTicket, parseBatch, sameText } from './logic.mjs'

const LEARN = '복호화가 실패하는 이유를 서버가 구분해서 알려 주면, 그 차이 자체가 암호문 안의 내용을 알려 주는 창구가 됩니다. 이 서버는 "패딩 오류"와 "형식 오류"를 다르게 답합니다.'
const KEY = randomBytes(16)
const TICKET = makeTicket(KEY, FLAG)
const CHECKS = makeCap({ perMinute: 6000, total: 60_000 })
const VERIFIES = makeCap({ perMinute: 60, total: 600 })
const MAX_BODY = 65_536
let solved = false

const NAMES = { ok: '성공(ok)', padding: '패딩 오류(padding)', format: '형식 오류(format)' }

const DEFENSE = '<div class="win"><strong>방어</strong><ul>'
  + '<li><strong>인증된 암호화(AEAD)</strong>를 씁니다. AES-GCM 같은 방식은 암호문이 바뀌었는지 먼저 확인하고, 바뀌었으면 복호화 결과를 만들지 않습니다.</li>'
  + '<li>실패는 <strong>하나의 일반화된 오류</strong>로만 답합니다. 패딩이 틀렸는지, 형식이 틀렸는지 알려 주지 않습니다(시간 차이도 없애야 합니다).</li>'
  + '<li>CBC 같은 방식을 꼭 써야 한다면 <strong>암호화한 뒤 MAC</strong>(encrypt-then-MAC)을 붙이고, MAC을 먼저 확인한 뒤에만 복호화합니다.</li>'
  + '<li>질의 횟수 상한과 비정상 요청 탐지를 두면 대량 질의를 어렵게 만들 수 있지만, 구분되는 응답 자체를 없애는 것이 근본 방어입니다.</li></ul></div>'

function front(url, extra = '') {
  return page('티켓 확인 창구', LEARN,
    `${extra}<p>동아리 행사 티켓 확인 서비스입니다. 티켓은 AES-128-CBC(PKCS#7)로 암호화한 JSON이며, 앞 16바이트가 IV입니다. 아래 값은 IV ‖ 암호문을 base64url로 쓴 것입니다.</p>`
    + `<h2>내 티켓</h2><pre id="ticket">${esc(TICKET)}</pre>`
    + `<p>티켓에는 <code>note</code> 항목에 플래그가 들어 있습니다. 키는 서버만 알고 있습니다.</p>`
    + `<h2>티켓 검사</h2><p>티켓 한 장, 또는 줄마다 한 장씩 최대 ${MAX_BATCH}장을 보냅니다. 서버는 장마다 <code>ok</code>, <code>padding</code>, <code>format</code> 중 하나로 답합니다.</p>`
    + '<form method="post" action="check"><p><label>티켓(줄바꿈으로 구분)<br><textarea name="tickets" rows="6" cols="60"></textarea></label></p><button>검사</button></form>'
    + '<h2>찾은 값 확인</h2><p>티켓의 <code>note</code> 항목 값을 입력하면 랩이 맞는지 확인하고, 맞으면 방어 설명을 보여 줍니다.</p>'
    + '<form method="post" action="verify"><p><label>note 값 <input type="text" name="note" maxlength="200" autocomplete="off"></label></p><button>확인</button></form>'
    + `<p><small>${esc(capLine('티켓 검사 수', CHECKS))}<br>${esc(capLine('확인 요청 수', VERIFIES))}</small></p>`
    + (solved ? DEFENSE : ''))
}

const refused = (res, taken, back) => send(res, 429, page('질의 한도', LEARN, `<p>${esc(capMessage(taken))}</p><p><a href="${back}">처음으로</a></p>`))
const bad = (res, text, back) => send(res, 400, page('요청을 받을 수 없음', LEARN, `<p>${esc(text)}</p><p><a href="${back}">처음으로</a></p>`))

serve(async (req, res, url) => {
  const back = home(url)
  if (req.method === 'GET' && url.pathname === '/') return send(res, 200, front(url))
  if (req.method !== 'POST' || (url.pathname !== '/check' && url.pathname !== '/verify')) return notFound(res)
  const form = await readForm(req, res, url.pathname === '/check' ? MAX_BODY : 2048)
  if (!form) return
  if (url.pathname === '/check') {
    const batch = parseBatch(form.get('tickets') ?? '')
    if (batch.error === 'empty') return bad(res, '검사할 티켓이 없습니다.', back)
    if (batch.error === 'too-many') return bad(res, `한 번에 ${MAX_BATCH}장까지만 보낼 수 있습니다.`, back)
    const taken = CHECKS.take(batch.items.length)
    if (!taken.ok) return refused(res, taken, back)
    const lines = batch.items.map((item, i) => { const code = checkTicket(KEY, item); return `${i + 1}\t${code}\t${NAMES[code]}` })
    return send(res, 200, page('검사 결과', LEARN, `<pre>${esc(lines.join('\n'))}</pre><p><small>${esc(capLine('티켓 검사 수', CHECKS))}</small></p><p><a href="${back}">처음으로</a></p>`))
  }
  const taken = VERIFIES.take()
  if (!taken.ok) return refused(res, taken, back)
  const right = sameText(form.get('note') ?? '', FLAG)
  if (right) solved = true
  send(res, right ? 200 : 400, page(right ? '맞습니다' : '맞지 않습니다', LEARN,
    right ? `<div class="win">찾은 값이 맞습니다.</div>${DEFENSE}<p><a href="${back}">처음으로</a></p>` : `<p>그 값이 아닙니다.</p><p><a href="${back}">처음으로</a></p>`))
})
