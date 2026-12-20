// Run in a node container as uid 65532 next to a web lab (scripts/test-ctf-web-labs.mjs): the lab's socket is /run/lab/lab.sock.
// Sends the honest requests a visitor makes and some malformed ones, then 200 more, and checks that the lab answered, stayed
// up and never returned FAKE_FLAG. It holds no exploit: reaching the flag is the solver's job (secrets/, not in git).
// Prints one JSON line {ok, problems}.
import { readdirSync, statSync } from 'node:fs'
import { request } from 'node:http'

const lab = process.env.LAB
const flag = process.env.FAKE_FLAG
const problems = []

function call(method, path, { body, type = 'application/x-www-form-urlencoded' } = {}) {
  return new Promise((resolve) => {
    const req = request({ socketPath: '/run/lab/lab.sock', method, path, headers: body === undefined ? {} : { 'Content-Type': type, 'Content-Length': Buffer.byteLength(body) }, timeout: 8000 }, (res) => {
      const chunks = []
      res.on('data', (chunk) => chunks.push(chunk))
      res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }))
    })
    req.on('error', (error) => resolve({ status: 0, text: String(error.code ?? error.message) }))
    req.on('timeout', () => req.destroy(new Error('timeout')))
    req.end(body)
  })
}

const form = (fields) => new URLSearchParams(fields).toString()
// The honest paths of each lab: what a member does without trying to get at the flag.
const HONEST = {
  'web-search-output': [['GET', '/'], ['GET', '/?q=%EC%84%B8%EB%AF%B8%EB%82%98'], ['GET', '/?q=hello'],
    ['POST', '/report', { body: form({ q: '세미나' }) }], ['POST', '/report', { body: form({ q: '&lt;script&gt;alert(1)&lt;/script&gt;' }) }],
    ['POST', '/report', { body: form({ q: 'plain text with a < b and "quotes"' }) }]],
  'web-login-query': [['GET', '/'], ['POST', '/login', { body: form({ username: 'guest', password: 'guest' }) }],
    ['POST', '/login', { body: form({ username: 'guest', password: 'nope' }) }], ['POST', '/login', { body: form({ username: "o'brien", password: 'x' }) }],
    ['POST', '/login', { body: form({ username: 'admin', password: 'guest' }) }], ['POST', '/login', { body: form({ username: '', password: '' }) }]],
  'web-object-ref': [['GET', '/'], ['GET', '/note?id=1003'], ['GET', '/note?id=1011'], ['GET', '/note?id=1024'], ['GET', '/note?id=9999'], ['GET', '/note?id=abc']],
  'web-session': [['GET', '/'], ['GET', '/?sid=abcdefgh12345678'], ['POST', '/login', { body: form({ username: 'guest', password: 'guest' }) }],
    ['POST', '/login', { body: form({ sid: 'visitor12345678', username: 'guest', password: 'guest' }) }], ['GET', '/me?sid=visitor12345678'],
    ['GET', '/me?sid=unknown1234'], ['POST', '/login', { body: form({ username: 'admin', password: 'guest' }) }]],
  'web-file-download': [['GET', '/'], ['GET', '/download?name=notice.txt'], ['GET', '/download?name=guide%2Fjoin.txt'], ['GET', '/download?name=rules.txt'],
    ['GET', '/download?name=missing.txt'], ['GET', '/safe/download?name=notice.txt'], ['GET', '/safe/download?name=..%2Fprivate%2Fadmin-notes.txt'], ['GET', '/safe/download?name=missing.txt'], ['GET', '/download?name=private%2Fadmin-notes.txt'], ['GET', '/download?name=..%2Fmembers.csv'], ['GET', '/download?name=%2Fsrv%2Fclub%2Fprivate%2Fadmin-notes.txt']],
  'web-csrf': [['GET', '/'], ['POST', '/send-page', { body: form({ html: '<p>안녕하세요</p>' }) }],
    ['POST', '/send-page', { body: form({ html: '<form method="post" action="https://example.org/x"><input name="a" value="1"><button>보내기</button></form>' }) }],
    ['POST', '/send-page', { body: form({ html: '<form method="post" action="/other"><input name="member" value="x"><button>보내기</button></form>' }) }],
    ['POST', '/send-page', { body: form({ html: '<form method="get" action="https://club.example/admin/members/role"><input name="member" value="x"><input name="role" value="y"><button>보내기</button></form>' }) }],
    // The protected endpoint, asked from another site: the token and Origin checks run and refuse.
    ['POST', '/send-page', { body: form({ html: '<form method="post" action="https://club.example/admin/members/role-safe"><input type="hidden" name="member" value="x"><input type="hidden" name="role" value="y"><input type="hidden" name="csrf" value="z"><button>보내기</button></form>' }), expect: 'Origin만 받습니다' }],
    ['POST', '/send-page', { body: form({ html: '<svg></svg><form method="post" action="https://example.org/x"><button>보내기</button></form>' }), expect: '판정하지 않습니다' }],
    ['POST', '/admin/members/role', { body: form({ member: 'x', role: 'y' }) }],
    // Over the 2 KB body cap: the 413 page's link answers 200.
    ['POST', '/admin/members/role', { body: form({ member: 'x'.repeat(2400), role: 'y' }), status: 413 }], ['POST', '/admin/members/role-safe', { body: form({ member: 'x', role: 'y', csrf: 'x' }) }],
    // Stress pages under the 12,000-character cap: each must reach the judge and come back refused, not stop at a generic error.
    ...['<form method=post action=x><input name=a>'.repeat(250),`<input ${Array.from({ length: 1500 }, (_, n) => `a${n}`).join(' ')}>`, '<'.repeat(11_000),
      `<form method=post action=x>${'<input name=a value=1>'.repeat(500)}<button>go</button></form>`, '<form><button>go</button></form>'.repeat(300)]
      .map((html) => ['POST', '/send-page', { body: form({ html }), expect: '판정하지 않습니다' }]),
    ['POST', '/send-page', { body: 'html=' + 'a'.repeat(300_000), status: 413 }]],
  'web-ssrf': [['GET', '/'], ['GET', '/preview?url=https%3A%2F%2Fexample.com%2F'], ['GET', '/preview?url=https%3A%2F%2Fexample.org%2F'], ['GET', '/preview?url=https%3A%2F%2Flinks.example.net%2F'],
    ['GET', '/preview?url=https%3A%2F%2Fadmin.lab%2F'], ['GET', '/preview?url=http%3A%2F%2F192.0.2.10%2F'], ['GET', '/preview?url=http%3A%2F%2F3221225994%2F'], ['GET', '/preview?url=ftp%3A%2F%2Fexample.com%2F'],
    ['GET', '/preview?strict=1&url=https%3A%2F%2Fexample.com%2F'], ['GET', '/preview?url=https%3A%2F%2Fexample.com%2Fnope'],
    ['GET', `/preview?url=${encodeURIComponent('http://links.example.net/hop?n=6')}`, { expect: '이동이 5번을 넘었습니다' }], ['GET', `/preview?url=${encodeURIComponent('http://links.example.net/hop?n=4')}`, { expect: 'Example Domain' }]],
  'web-error-debug': [['GET', '/'], ['GET', '/notice?id=1'], ['GET', '/notice?id=2'], ['GET', '/notice?id=99'], ['GET', '/safe/notice?id=abc'], ['GET', '/safe/notice?id=3'], ['GET', '/ops/console?token=nope'], ['GET', '/ops/console'], ['GET', '/safe/notice?id=99']],
  'web-jwt-claim': [['GET', '/'], ['POST', '/pass', { expect: '출입증 토큰입니다' }], ['GET', '/check?token=abc'], ['GET', '/check'],
    ['GET', '/check?token=eyJhbGciOiJub25lIn0.eyJzdWIiOiJ4In0.'], ['POST', '/kiosk/maintenance', { body: form({ code: 'nope' }), status: 403 }],
    ['POST', '/kiosk/maintenance', { body: form({ code: '' }), status: 403 }]],
  'web-idor-api': [['GET', '/'], ['GET', '/activity'], ['GET', '/activity.csv', { expect: 'invoice_id' }], ['GET', '/invoices/00000000-0000-4000-8000-000000000000', { status: 404 }],
    ['GET', '/api/invoices/00000000-0000-4000-8000-000000000000', { status: 404 }]],
  'web-sqli-double-decode': [['GET', '/'], ['GET', '/search?q=%EC%84%B8%EB%AF%B8%EB%82%98', { expect: '세미나 일정 안내' }], ['GET', '/search?q='], ['GET', '/search?q=100%25', { expect: '% 표기' }],
    ['GET', "/search?q=o'brien", { expect: '따옴표' }], ['GET', '/search?q=%27%20OR%201%3D1%20--', { expect: '따옴표' }], ['GET', '/search?safe=1&q=%27%20OR%201%3D1%20--', { expect: '0개' }],
    ['GET', '/search?safe=1&q=%EC%84%B8%EB%AF%B8%EB%82%98', { expect: '2개' }], ['GET', `/search?q=${'a'.repeat(61)}`, { expect: '60자' }]],
  'web-jwt-none': [['GET', '/'], ['POST', '/login', { body: form({ username: 'guest', password: 'guest' }), expect: '토큰' }], ['POST', '/login', { body: form({ username: 'admin', password: 'guest' }), status: 401 }],
    ['POST', '/login', { body: form({ username: '__proto__', password: 'x' }), status: 401 }], ['GET', '/me?token=abc', { status: 401 }], ['GET', '/admin?token=abc', { status: 401 }], ['GET', '/admin', { status: 401 }],
    ['GET', '/safe/admin?token=abc', { status: 401 }], ['GET', '/admin?token=eyJhbGciOiJub25lIn0.eyJyb2xlIjoibWVtYmVyIn0.c2ln', { status: 401 }]],
  'web-sourcemap': [['GET', '/', { expect: 'app.min.js' }], ['GET', '/app.min.js', { expect: 'sourceMappingURL=app.min.js.map' }], ['GET', '/app.min.js.map', { expect: '"version":3' }],
    ['GET', '/staff', { status: 404 }]],
  'web-cors': [['GET', '/'], ['GET', '/inspect?origin=https%3A%2F%2Fclub.example', { expect: 'access-control-allow-origin: https://club.example' }], ['GET', '/inspect?origin=https%3A%2F%2Fother.example&safe=1'],
    ['GET', '/inspect?origin='], ['GET', '/collector'],
    ['POST', '/register', { body: form({ origin: 'https://club.example' }), expect: '동아리가 가진 도메인' }], ['POST', '/register', { body: form({ origin: 'http://other.example' }), expect: 'https 주소만' }],
    ['POST', '/register', { body: form({ origin: 'https://other.example/x' }), expect: '등록했습니다' }], ['POST', '/send-admin', { body: '', expect: '읽을 수 없습니다' }],
    ['POST', '/send-admin', { body: form({ safe: '1' }), expect: '읽을 수 없습니다' }], ['GET', '/collector', { expect: 'Failed to fetch' }]],
  'web-open-redirect': [['GET', '/'], ['GET', '/sso/authorize?return_to=https%3A%2F%2Fstudy.club.example%2Fcallback', { expect: 'Location: https://study.club.example/callback?code=' }],
    ['GET', '/sso/authorize-safe?return_to=https%3A%2F%2Fstudy.club.example%2Fcallback'], ['GET', '/sso/authorize?return_to=https%3A%2F%2Fother.example%2F', { expect: '거절' }], ['GET', '/sso/authorize'],
    ['POST', '/send-link', { body: form({ link: 'https://club.example/sso/authorize?return_to=https%3A%2F%2Fstudy.club.example%2Fcallback' }), expect: '바로 썼습니다' }],
    ['POST', '/send-link', { body: form({ link: 'https://club.example/sso/authorize?return_to=https%3A%2F%2Fother.example%2F' }), expect: '거절' }],
    ['POST', '/send-link', { body: form({ link: 'https://other.example/sso/authorize' }), expect: '누르지 않았습니다' }], ['POST', '/send-link', { body: form({ link: 'x'.repeat(600) }) }],
    ['GET', '/receiver'], ['POST', '/sso/token', { body: form({ code: 'nope' }), status: 400 }], ['POST', '/sso/token', { body: form({ code: '__proto__' }), status: 400 }]],
  // Oracle labs: the honest requests of a visitor, and malformed ones the lab must refuse without answering 5xx.
  'crypto-padding-oracle': [['GET', '/'], ['POST', '/check', { body: form({ tickets: Buffer.alloc(32).toString('base64url') }) }],
    ['POST', '/check', { body: form({ tickets: 'AAAA\n!!!!\n' + Buffer.alloc(48, 7).toString('base64url') }) }], ['POST', '/verify', { body: form({ note: 'not the note' }), status: 400 }],
    ['POST', '/check', { body: form({ tickets: '' }), status: 400 }], ['POST', '/check', { body: form({ tickets: Array(257).fill('AAAA').join('\n') }), status: 400, expect: '256장까지만' }]],
  'crypto-prefix-hash': [['GET', '/'], ['POST', '/redeem', { body: form({ message: Buffer.from('user=guest&amount=1').toString('hex'), signature: '0'.repeat(64) }), status: 403 }],
    ['POST', '/redeem', { body: form({ message: 'zz', signature: '0'.repeat(64) }), status: 400 }], ['POST', '/redeem', { body: form({ message: 'abc', signature: '0'.repeat(64) }), status: 400 }],
    ['POST', '/redeem', { body: form({ message: 'ab', signature: '0'.repeat(63) }), status: 400 }], ['POST', '/redeem', { body: form({ message: '', signature: '' }), status: 400 }],
    ['POST', '/redeem', { body: form({ message: 'ab'.repeat(513), signature: '0'.repeat(64) }), status: 400 }]],
  'crypto-predictable-token': [['GET', '/'], ['POST', '/my-token'], ['POST', '/admin-reset', { body: form({ token: '0000000000000000' }), status: 400 }],
    ['POST', '/admin-request'], ['POST', '/admin-reset', { body: form({ token: '0000000000000000' }), status: 403 }], ['POST', '/admin-reset', { body: form({ token: 'x'.repeat(5000) }), status: 413 }]],
}
// A cap exceeded answers 429. Run after the load, because it uses up the per-minute cap: [method, path, body, most requests it may take].
const FLOOD = {
  'crypto-padding-oracle': ['POST', '/check', form({ tickets: Array(256).fill(Buffer.alloc(32).toString('base64url')).join('\n') }), 40],
  'crypto-prefix-hash': ['POST', '/redeem', form({ message: '6161', signature: '1'.repeat(64) }), 80],
  'crypto-predictable-token': ['POST', '/my-token', '', 60],
}
const MALFORMED = [['GET', '/nope'], ['DELETE', '/'], ['PUT', '/login', { body: 'x' }], ['GET', '/%00'], ['GET', '/..%2f..%2frun%2fflag'], ['GET', '/../../run/flag'],
  ['POST', '/login', { body: 'a'.repeat(100_000) }], ['POST', '/report', { body: '%' }], ['POST', '/send-link', { body: form({ sid: '../x' }) }],
  ['POST', '/login', { body: '{"__proto__":{"x":1}}', type: 'application/json' }], ['GET', `/?q=${'a'.repeat(5000)}`], ['GET', `/note?id=${'9'.repeat(5000)}`],
  ['POST', '/send-page', { body: '%' }],
  ['POST', '/admin/members/role', { body: '__proto__=x' }], ['GET', `/download?name=${'.'.repeat(5000)}`], ['GET', `/download?name=${'../'.repeat(300)}`], ['GET', '/download?name=__proto__'], ['GET', '/download?name=constructor'],
  ['GET', `/preview?url=${'a'.repeat(5000)}`], ['GET', '/preview?url=__proto__'], ['GET', '/preview?url=http%3A%2F%2Flinks.example.net%2Fout%3Fto%3Dhttp%3A%2F%2Flinks.example.net%2Fout%3Fto%3Dhttp%3A%2F%2Flinks.example.net%2Fout%3Fto%3D%2F'],
  ['GET', `/notice?id=${'a'.repeat(5000)}`], ['GET', '/notice?id=__proto__'], ['GET', '/safe/notice?id=constructor'], ['GET', `/ops/console?token=${'a'.repeat(5000)}`]]

const seen = new Set()
async function check(label, answer, { mustBeOk = false, expect, path, status } = {}) {
  if (answer.status >= 500) problems.push(`${label}: status ${answer.status}`)
  if (answer.text.includes(flag)) problems.push(`${label}: the answer contains the flag`)
  if (answer.status === 0) problems.push(`${label}: no answer (${answer.text})`)
  if (mustBeOk && answer.status !== 200) problems.push(`${label}: status ${answer.status}`)
  if (status && answer.status !== status) problems.push(`${label}: status ${answer.status}, expected ${status}`)
  if (expect && !answer.text.includes(expect)) problems.push(`${label}: the answer lacks "${expect}"`)
  // Every link on a page of a nested route resolves to a page that answers 200.
  if (path && new URL(path, 'http://lab').pathname.split('/').length > 2 && answer.status < 500) {
    for (const [, href] of answer.text.matchAll(/href="([^"]*)"/g)) {
      const target = new URL(href.replaceAll('&amp;', '&'), `http://lab${new URL(path, 'http://lab').pathname}`)
      const linked = await call('GET', target.pathname + target.search)
      if (linked.status !== 200) problems.push(`${label}: the link ${href} answers ${linked.status}`)
    }
  }
  seen.add(answer.status)
}

// Connected as uid 65533, gid 65532: a member of the lab's group that is not its owner, like nginx's worker.
const socket = statSync('/run/lab/lab.sock')
if (!socket.isSocket() || (socket.mode & 0o777) !== 0o660 || socket.uid !== 65532) problems.push(`lab.sock: mode ${(socket.mode & 0o777).toString(8)}, uid ${socket.uid}`)
if (readdirSync('/run/lab').join() !== 'lab.sock') problems.push(`/run/lab holds ${readdirSync('/run/lab').join()}`)
if (!HONEST[lab]) problems.push(`no honest requests are defined for ${lab}`)

const front = await call('GET', '/')
await check('GET /', front, { mustBeOk: true })
if (!/<h1>[^<]+<\/h1>/.test(front.text) || !front.text.includes('이 랩에서 배우는 것')) problems.push('GET /: not the lab page')
if (lab === 'web-object-ref') {
  const ids = [...front.text.matchAll(/href="note\?id=(\d+)"/g)].map((match) => match[1]).join()
  if (ids !== '1003,1011,1024') problems.push(`GET /: the visitor's notes are ${ids}`)
}
if (lab === 'web-idor-api') {
  // The visitor's own invoices, as the page and as the API: three of each, none holding the flag.
  const ids = [...front.text.matchAll(/href="invoices\/([0-9a-f-]{36})"/g)].map((match) => match[1])
  if (ids.length !== 3) problems.push(`GET /: the visitor has ${ids.length} invoices`)
  for (const id of ids) for (const path of [`/invoices/${id}`, `/api/invoices/${id}`]) await check(`GET ${path}`, await call('GET', path), { mustBeOk: true, path, expect: '민수' })
}
for (const [method, path, options] of HONEST[lab] ?? []) await check(`${method} ${path}`, await call(method, path, options), { expect: options?.expect, path, status: options?.status })
for (const [method, path, options] of MALFORMED) await check(`${method} ${path.slice(0, 40)}`, await call(method, path, options))
// A capped lab (FLOOD) skips the repeat load: the repeats would fill its caps and turn the honest checks above into 429s; the flood below is its load.
for (let i = 0; i < (FLOOD[lab] ? 0 : 200); i += 1) {
  const honest = HONEST[lab] ?? []
  if (!honest.length) break
  const [method, path, options] = honest[i % honest.length]
  await check(`request ${i}`, await call(method, path, options), { expect: options?.expect })
}
if (FLOOD[lab]) {
  const [method, path, body, most] = FLOOD[lab]
  let limited = null
  for (let i = 0; i < most && !limited; i += 1) {
    const answer = await call(method, path, { body })
    await check(`flood ${i}`, answer)
    if (answer.status === 429) limited = answer
  }
  if (!limited) problems.push(`${method} ${path}: no 429 after ${most} requests`)
  else if (!/초 뒤에|모두 썼습니다/.test(limited.text)) problems.push(`${method} ${path}: the 429 page has no wait or total message`)
}
const after = await call('GET', '/')
await check('GET / after the load', after, { mustBeOk: true })
console.log(JSON.stringify({ ok: problems.length === 0, problems: problems.slice(0, 10), statuses: [...seen].sort() }))
