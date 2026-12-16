// 랩 2: 로그인 폼 질의. 아이디를 SQL 문자열에 이어 붙인다(가르치려는 약점은 이것 하나). 비밀번호는 해시를 만들어 넣으므로 주입 자리가 아니다.
import { createHash, randomBytes } from 'node:crypto'
import { DatabaseSync, constants } from 'node:sqlite'
import { FLAG, esc, notFound, page, readForm, send, serve } from '../_common/lab.mjs'

const MAX_FIELD = 64
const LEARN = '입력이 그대로 SQL 문장의 일부가 되는 경계를 봅니다. 이 로그인 폼은 아이디를 문자열로 이어 붙여 질의를 만듭니다.'
const sha256 = (text) => createHash('sha256').update(text).digest('hex')

const db = new DatabaseSync(':memory:')
db.exec('PRAGMA hard_heap_limit = 24000000')
db.exec('CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT NOT NULL, pw TEXT NOT NULL, role TEXT NOT NULL, note TEXT NOT NULL)')
const seed = db.prepare('INSERT INTO users (username, pw, role, note) VALUES (?, ?, ?, ?)')
seed.run('guest', sha256('guest'), '일반 회원', '환영합니다. 아직 작성한 메모가 없습니다.')
seed.run('minsu', sha256(randomBytes(18).toString('base64url')), '일반 회원', '스터디 일정은 금요일입니다.')
seed.run('admin', sha256(randomBytes(18).toString('base64url')), '관리자', `관리자 메모: ${FLAG}`)
seed.run('jiwoo', sha256(randomBytes(18).toString('base64url')), '일반 회원', '동아리방 열쇠는 사무실에 있습니다.')

// Containment, not part of the lesson: a query may only read. Recursion, pragmas, attach and the functions that build
// huge values are refused, so an injected statement cannot hang or fill this small container.
const REFUSED_FUNCTIONS = new Set(['randomblob', 'zeroblob', 'load_extension', 'readfile', 'writefile', 'printf', 'format'])
db.setAuthorizer((action, _first, name) => { // for a function call the third argument is its name
  if (action === constants.SQLITE_SELECT || action === constants.SQLITE_READ) return constants.SQLITE_OK
  if (action === constants.SQLITE_FUNCTION && !REFUSED_FUNCTIONS.has(String(name).toLowerCase())) return constants.SQLITE_OK
  return constants.SQLITE_DENY
})

function front(message = '') {
  return page('회원 로그인', LEARN,
    `${message}<form method="post" action="login"><p><label>아이디 <input type="text" name="username" maxlength="${MAX_FIELD}" autocomplete="off"></label></p>`
    + `<p><label>비밀번호 <input type="password" name="password" maxlength="${MAX_FIELD}"></label></p><button>로그인</button></form>`
    + '<p><small>연습용 계정: guest / guest</small></p>')
}

const DEFENSE = '<div class="win"><strong>방어</strong><ul>'
  + '<li>입력을 문자열로 이어 붙이지 않고 <strong>파라미터 바인딩(준비된 질의)</strong>으로 넘깁니다: <code>WHERE username = ? AND pw = ?</code>. 값은 어떤 문자가 들어 있어도 SQL이 아니라 값으로만 쓰입니다.</li>'
  + '<li>따옴표를 지우거나 바꾸는 필터는 방어가 아닙니다. 값과 문장을 분리하는 것이 방어입니다.</li>'
  + '<li>DB 계정은 필요한 테이블만 읽을 수 있게 최소 권한으로 둡니다.</li></ul></div>'

async function login(req, res) {
  const form = await readForm(req, res)
  if (!form) return
  const username = form.get('username') ?? ''
  const password = form.get('password') ?? ''
  if (username.length > MAX_FIELD || password.length > MAX_FIELD) return send(res, 400, front('<p>입력이 너무 깁니다.</p>'))
  // This line is the lab's weakness: `username` is joined into the statement.
  const sql = `SELECT username, role, note FROM users WHERE username = '${username}' AND pw = '${sha256(password)}'`
  let row
  try { row = db.prepare(sql).get() } catch { return send(res, 200, front('<p>질의를 처리하지 못했습니다.</p>')) }
  if (!row) return send(res, 200, front('<p>아이디나 비밀번호가 맞지 않습니다.</p>'))
  const solved = String(row.note).includes(FLAG)
  send(res, 200, page('로그인했습니다', LEARN,
    `<p><strong>${esc(row.username)}</strong> (${esc(row.role)})님, 환영합니다.</p><p>${esc(row.note)}</p>${solved ? DEFENSE : ''}<p><a href="./">처음으로</a></p>`))
}

serve(async (req, res, url) => {
  if (url.pathname === '/' && req.method === 'GET') return send(res, 200, front())
  if (url.pathname === '/login' && req.method === 'POST') return login(req, res)
  notFound(res)
})
