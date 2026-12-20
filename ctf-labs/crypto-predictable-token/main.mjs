// 랩 C: 예측 가능한 난수. 비밀번호 재설정 토큰을 java.util.Random과 같은 생성기로 만든다(가르치려는 약점은 이것 하나).
// 시드는 인스턴스마다 crypto.randomBytes로 정한다: 약점은 시드가 아니라 생성기입니다. 시도 횟수는 이 랩 안에서 센다.
import { randomBytes } from 'node:crypto'
import { capLine, capMessage, makeCap } from '../_common/caps.mjs'
import { FLAG, esc, home, notFound, page, readForm, send, serve } from '../_common/lab.mjs'
import { JavaRandom, makeToken, sameToken } from './logic.mjs'

const LEARN = '재설정 토큰이 무작위처럼 보여도, 토큰을 만드는 생성기의 상태를 출력에서 되짚을 수 있으면 다음 토큰을 계산할 수 있습니다. 이 서버는 java.util.Random과 같은 생성기를 씁니다.'
const RANDOM = new JavaRandom(BigInt(`0x${randomBytes(8).toString('hex')}`))
const OWN = makeCap({ perMinute: 20, total: 50 })
const ADMIN_REQUESTS = makeCap({ perMinute: 5, total: 20 })
const ADMIN_TRIES = makeCap({ perMinute: 5, total: 20 })
let adminToken = null // the admin's current token: only the latest request counts, and it is used up by the first right answer
const mine = []

const DEFENSE = '<div class="win"><strong>방어</strong><ul>'
  + '<li>토큰은 <strong>암호학적으로 안전한 난수</strong>(<code>crypto.randomBytes</code>, <code>SecureRandom</code>)로 만듭니다. <code>java.util.Random</code>, <code>Math.random</code> 같은 일반 생성기는 출력 몇 개로 상태를 알아낼 수 있습니다.</li>'
  + '<li>토큰은 <strong>충분히 길게</strong>(128비트 이상) 만들고, <strong>한 번만 쓰게</strong> 하며, <strong>짧은 시간 뒤 만료</strong>시킵니다.</li>'
  + '<li>토큰 요청과 확인에 <strong>횟수 제한</strong>을 둡니다. 이 랩의 상한도 같은 이유로 있습니다.</li></ul></div>'

function front() {
  return page('비밀번호 재설정', LEARN,
    '<p>동아리 사이트의 비밀번호 재설정은 토큰 16자리(16진수)를 만들어 보냅니다. 토큰은 같은 생성기에서 <code>nextInt()</code> 출력 두 개(각 32비트)를 이어 붙인 것입니다. 생성기는 <code>java.util.Random</code>과 같은 48비트 선형 합동 생성기(곱 <code>0x5DEECE66D</code>, 더함 <code>0xB</code>, 법 2^48)입니다.</p>'
    + '<h2>내 계정 토큰</h2><form method="post" action="my-token"><button>내 재설정 토큰 받기</button></form>'
    + `<pre id="tokens">${esc(mine.join('\n') || '(아직 없음)')}</pre>`
    + '<h2>관리자 재설정</h2><p>관리자 재설정을 요청하면 서버가 같은 생성기에서 관리자의 토큰을 만듭니다. 토큰은 화면에 보이지 않습니다.</p>'
    + '<form method="post" action="admin-request"><button>관리자 재설정 요청</button></form>'
    + '<form method="post" action="admin-reset"><p><label>관리자 토큰 <input type="text" name="token" maxlength="40" autocomplete="off"></label></p><button>관리자 계정 열기</button></form>'
    + `<p><small>${esc(capLine('내 토큰 요청', OWN))}<br>${esc(capLine('관리자 재설정 요청', ADMIN_REQUESTS))}<br>${esc(capLine('관리자 토큰 시도', ADMIN_TRIES))}</small></p>`)
}

const back = (url) => `<p><a href="${home(url)}">처음으로</a></p>`
const refused = (res, url, taken) => send(res, 429, page('요청 한도', LEARN, `<p>${esc(capMessage(taken))}</p>${back(url)}`))

serve(async (req, res, url) => {
  if (req.method === 'GET' && url.pathname === '/') return send(res, 200, front())
  if (req.method !== 'POST' || !['/my-token', '/admin-request', '/admin-reset'].includes(url.pathname)) return notFound(res)
  const form = await readForm(req, res, 512)
  if (!form) return
  if (url.pathname === '/my-token') {
    const taken = OWN.take()
    if (!taken.ok) return refused(res, url, taken)
    mine.push(makeToken(RANDOM))
    return send(res, 200, front())
  }
  if (url.pathname === '/admin-request') {
    const taken = ADMIN_REQUESTS.take()
    if (!taken.ok) return refused(res, url, taken)
    adminToken = makeToken(RANDOM)
    return send(res, 200, page('관리자 재설정을 요청했습니다', LEARN, `<p>관리자에게 재설정 토큰을 보냈습니다. 토큰은 여기서 볼 수 없습니다.</p>${back(url)}`))
  }
  if (adminToken === null) return send(res, 400, page('요청이 없습니다', LEARN, `<p>먼저 관리자 재설정을 요청하세요.</p>${back(url)}`))
  const taken = ADMIN_TRIES.take()
  if (!taken.ok) return refused(res, url, taken)
  if (!sameToken(form.get('token') ?? '', adminToken)) return send(res, 403, page('열 수 없음', LEARN, `<p>토큰이 맞지 않습니다.</p><p><small>${esc(capLine('관리자 토큰 시도', ADMIN_TRIES))}</small></p>${back(url)}`))
  adminToken = null
  send(res, 200, page('관리자 계정', LEARN, `<p>관리자 메모: <code>${esc(FLAG)}</code></p>${DEFENSE}${back(url)}`))
})
