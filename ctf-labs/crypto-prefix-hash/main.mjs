// 랩 B: 서명 대신 단순 해시. 메시지 서명을 SHA-256(비밀 ‖ 메시지)로 만든다(가르치려는 약점은 이것 하나).
// 비밀 16바이트는 인스턴스마다 무작위이고 길이는 화면에 적혀 있다. 시도 횟수는 이 랩 안에서 센다.
import { randomBytes } from 'node:crypto'
import { capLine, capMessage, makeCap } from '../_common/caps.mjs'
import { FLAG, esc, home, notFound, page, readForm, send, serve } from '../_common/lab.mjs'
import { MAX_MESSAGE_BYTES, SECRET_LENGTH, redeem, sign } from './logic.mjs'

const LEARN = '메시지가 바뀌지 않았다는 증명을 "비밀 ‖ 메시지"의 해시로 만들면, 비밀을 몰라도 해시 값만으로 뒤에 내용을 덧붙인 메시지의 서명을 만들 수 있는 경우가 있습니다.'
const SECRET = randomBytes(SECRET_LENGTH)
const SAMPLE = Buffer.from('user=guest&amount=1000')
const SAMPLE_SIGNATURE = sign(SECRET, SAMPLE).toString('hex')
// A malformed request is refused before it is counted; the all-zero secret is never used to judge a signature.
const NO_SECRET = Buffer.alloc(SECRET_LENGTH)
const ATTEMPTS = makeCap({ perMinute: 60, total: 500 })

const DEFENSE = '<div class="win"><strong>방어</strong><ul>'
  + '<li><strong>HMAC-SHA256</strong>을 씁니다. HMAC은 비밀을 안쪽과 바깥쪽 두 번에 나누어 섞어서, 해시 값에서 이어서 계산하는 길이 확장이 통하지 않습니다.</li>'
  + '<li>서명은 <strong>상수 시간 비교</strong>(<code>timingSafeEqual</code> 등)로 확인합니다. 이 랩도 그렇게 확인하므로 비교 시간으로는 알아낼 수 없습니다.</li>'
  + '<li>SHA-3처럼 길이 확장이 없는 해시나, 처음부터 서명 방식(HMAC, 전자서명)으로 설계된 도구를 씁니다. 메시지의 해석 규칙(같은 키가 여러 번이면 무엇을 따를지)도 서명 대상과 일치시켜야 합니다.</li></ul></div>'

function front() {
  return page('쿠폰 서명 확인', LEARN,
    `<p>동아리 쿠폰 서버는 메시지에 서명을 붙여 위조를 막는다고 합니다. 서명은 <code>SHA-256(비밀 ‖ 메시지)</code>의 16진수 값이고, 비밀은 서버만 아는 <strong>${SECRET_LENGTH}바이트</strong> 무작위 값입니다.</p>`
    + `<h2>서명된 예시 메시지</h2><pre id="message">${esc(SAMPLE.toString('utf8'))}</pre><p>메시지(16진수 바이트): <code id="message-hex">${SAMPLE.toString('hex')}</code></p><p>서명: <code id="signature">${SAMPLE_SIGNATURE}</code></p>`
    + '<h2>메시지 해석 규칙</h2><p>메시지 바이트를 Latin-1 글자로 보고 <code>&amp;</code>로 나눈 뒤, 각 조각을 첫 <code>=</code>에서 키와 값으로 나눕니다. 같은 키가 여러 번 나오면 <strong>마지막 값</strong>이 쓰입니다. 서명이 맞고 <code>role</code>의 값이 <code>admin</code>이면 관리자 쿠폰을 줍니다.</p>'
    + `<h2>쿠폰 사용</h2><p>메시지는 16진수 바이트로 보냅니다(0x80이나 0x00도 보낼 수 있습니다, 최대 ${MAX_MESSAGE_BYTES}바이트). 서명은 64자리 16진수입니다.</p>`
    + '<form method="post" action="redeem"><p><label>메시지(16진수) <input type="text" name="message" maxlength="1024" autocomplete="off"></label></p>'
    + '<p><label>서명(16진수) <input type="text" name="signature" maxlength="64" autocomplete="off"></label></p><button>사용</button></form>'
    + `<p><small>${esc(capLine('쿠폰 사용 시도', ATTEMPTS))}</small></p>`)
}

const back = (url) => `<p><a href="${home(url)}">처음으로</a></p>`

serve(async (req, res, url) => {
  if (req.method === 'GET' && url.pathname === '/') return send(res, 200, front())
  if (req.method !== 'POST' || url.pathname !== '/redeem') return notFound(res)
  const form = await readForm(req, res, 4096)
  if (!form) return
  const message = form.get('message') ?? ''
  const signature = form.get('signature') ?? ''
  if (redeem(NO_SECRET, message, signature) === 'malformed') return send(res, 400, page('요청을 받을 수 없음', LEARN, `<p>메시지와 64자리 서명을 16진수로 보내세요(메시지는 최대 ${MAX_MESSAGE_BYTES}바이트).</p>${back(url)}`))
  const taken = ATTEMPTS.take()
  if (!taken.ok) return send(res, 429, page('시도 한도', LEARN, `<p>${esc(capMessage(taken))}</p>${back(url)}`))
  const result = redeem(SECRET, message, signature)
  if (result === 'admin') return send(res, 200, page('관리자 쿠폰', LEARN, `<p>관리자 쿠폰 메모: <code>${esc(FLAG)}</code></p>${DEFENSE}${back(url)}`))
  const text = result === 'bad-signature' ? '서명이 맞지 않습니다.' : '서명은 맞지만 role이 admin이 아닙니다.'
  send(res, 403, page('사용할 수 없음', LEARN, `<p>${text}</p><p><small>${esc(capLine('쿠폰 사용 시도', ATTEMPTS))}</small></p>${back(url)}`))
})
