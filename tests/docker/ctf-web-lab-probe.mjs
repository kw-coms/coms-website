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
    ['GET', '/download?name=missing.txt'], ['GET', '/download?name=private%2Fadmin-notes.txt'], ['GET', '/download?name=..%2Fmembers.csv'], ['GET', '/download?name=%2Fsrv%2Fclub%2Fprivate%2Fadmin-notes.txt']],
  'web-csrf': [['GET', '/'], ['POST', '/send-page', { body: form({ html: '<p>안녕하세요</p>' }) }],
    ['POST', '/send-page', { body: form({ html: '<form method="post" action="https://example.org/x"><input name="a" value="1"><button>보내기</button></form>' }) }],
    ['POST', '/send-page', { body: form({ html: '<form method="post" action="/other"><input name="member" value="민수"><button>보내기</button></form>' }) }],
    ['POST', '/send-page', { body: form({ html: '<form method="get" action="https://club.example/admin/members/role"><input name="member" value="민수"><input name="role" value="admin"><button>보내기</button></form>' }) }],
    ['POST', '/admin/members/role', { body: form({ member: '민수', role: 'admin' }) }], ['POST', '/admin/members/role-safe', { body: form({ member: '민수', role: 'admin', csrf: 'x' }) }]],
  'web-ssrf': [['GET', '/'], ['GET', '/preview?url=https%3A%2F%2Fexample.com%2F'], ['GET', '/preview?url=https%3A%2F%2Fexample.org%2F'], ['GET', '/preview?url=https%3A%2F%2Flinks.example.net%2F'],
    ['GET', '/preview?url=https%3A%2F%2Fadmin.lab%2F'], ['GET', '/preview?url=http%3A%2F%2F192.0.2.10%2F'], ['GET', '/preview?url=http%3A%2F%2F3221225994%2F'], ['GET', '/preview?url=ftp%3A%2F%2Fexample.com%2F'],
    ['GET', '/preview?strict=1&url=https%3A%2F%2Fexample.com%2F'], ['GET', '/preview?url=https%3A%2F%2Fexample.com%2Fnope']],
  'web-error-debug': [['GET', '/'], ['GET', '/notice?id=1'], ['GET', '/notice?id=2'], ['GET', '/notice?id=99'], ['GET', '/safe/notice?id=abc'], ['GET', '/safe/notice?id=3'], ['GET', '/ops/console?token=nope'], ['GET', '/ops/console']],
}
const MALFORMED = [['GET', '/nope'], ['DELETE', '/'], ['PUT', '/login', { body: 'x' }], ['GET', '/%00'], ['GET', '/..%2f..%2frun%2fflag'], ['GET', '/../../run/flag'],
  ['POST', '/login', { body: 'a'.repeat(100_000) }], ['POST', '/report', { body: '%' }], ['POST', '/send-link', { body: form({ sid: '../x' }) }],
  ['POST', '/login', { body: '{"__proto__":{"x":1}}', type: 'application/json' }], ['GET', `/?q=${'a'.repeat(5000)}`], ['GET', `/note?id=${'9'.repeat(5000)}`],
  ['POST', '/send-page', { body: '%' }], ['POST', '/send-page', { body: form({ html: '<form method=post action=x><input name=a>'.repeat(600) }) }],
  ['POST', '/send-page', { body: form({ html: `<input ${'a '.repeat(5000)}>` }) }], ['POST', '/send-page', { body: form({ html: '<'.repeat(13_000) }) }], ['POST', '/send-page', { body: 'html=' + 'a'.repeat(300_000) }],
  ['POST', '/admin/members/role', { body: '__proto__=x' }], ['GET', `/download?name=${'.'.repeat(5000)}`], ['GET', `/download?name=${'../'.repeat(300)}`], ['GET', '/download?name=__proto__'], ['GET', '/download?name=constructor'],
  ['GET', `/preview?url=${'a'.repeat(5000)}`], ['GET', '/preview?url=__proto__'], ['GET', '/preview?url=http%3A%2F%2Flinks.example.net%2Fout%3Fto%3Dhttp%3A%2F%2Flinks.example.net%2Fout%3Fto%3Dhttp%3A%2F%2Flinks.example.net%2Fout%3Fto%3D%2F'],
  ['GET', `/notice?id=${'a'.repeat(5000)}`], ['GET', '/notice?id=__proto__'], ['GET', '/safe/notice?id=constructor'], ['GET', `/ops/console?token=${'a'.repeat(5000)}`]]

const seen = new Set()
function check(label, answer, { mustBeOk = false } = {}) {
  if (answer.status >= 500) problems.push(`${label}: status ${answer.status}`)
  if (answer.text.includes(flag)) problems.push(`${label}: the answer contains the flag`)
  if (answer.status === 0) problems.push(`${label}: no answer (${answer.text})`)
  if (mustBeOk && answer.status !== 200) problems.push(`${label}: status ${answer.status}`)
  seen.add(answer.status)
}

// Connected as uid 65533, gid 65532: a member of the lab's group that is not its owner, like nginx's worker.
const socket = statSync('/run/lab/lab.sock')
if (!socket.isSocket() || (socket.mode & 0o777) !== 0o660 || socket.uid !== 65532) problems.push(`lab.sock: mode ${(socket.mode & 0o777).toString(8)}, uid ${socket.uid}`)
if (readdirSync('/run/lab').join() !== 'lab.sock') problems.push(`/run/lab holds ${readdirSync('/run/lab').join()}`)
if (!HONEST[lab]) problems.push(`no honest requests are defined for ${lab}`)

const front = await call('GET', '/')
check('GET /', front, { mustBeOk: true })
if (!/<h1>[^<]+<\/h1>/.test(front.text) || !front.text.includes('이 랩에서 배우는 것')) problems.push('GET /: not the lab page')
if (lab === 'web-object-ref') {
  const ids = [...front.text.matchAll(/href="note\?id=(\d+)"/g)].map((match) => match[1]).join()
  if (ids !== '1003,1011,1024') problems.push(`GET /: the visitor's notes are ${ids}`)
}
for (const [method, path, options] of HONEST[lab] ?? []) check(`${method} ${path}`, await call(method, path, options))
for (const [method, path, options] of MALFORMED) check(`${method} ${path.slice(0, 40)}`, await call(method, path, options))
for (let i = 0; i < 200; i += 1) {
  const honest = HONEST[lab] ?? []
  if (!honest.length) break
  const [method, path, options] = honest[i % honest.length]
  check(`request ${i}`, await call(method, path, options))
}
const after = await call('GET', '/')
check('GET / after the load', after, { mustBeOk: true })
console.log(JSON.stringify({ ok: problems.length === 0, problems: problems.slice(0, 10), statuses: [...seen].sort() }))
