// 랩 5: 파일 내려받기. 이름에서 '../'를 한 번만 지우고 기준 폴더에 붙인다(가르치려는 약점은 이것 하나).
// 파일 시스템은 메모리의 가짜입니다(경로 -> 내용 Map). 실제 파일은 읽지 않습니다.
import { posix } from 'node:path'
import { FLAG, esc, home, notFound, page, send, serve } from '../_common/lab.mjs'

const BASE = '/srv/club/public'
const MAX_NAME = 200
const LEARN = '사용자가 정한 파일 이름으로 파일을 내려받게 할 때, 이름을 어떻게 다듬고 "기준 폴더 안인지"를 어떻게 확인하는지가 핵심입니다. 이 서버는 이름에서 <code>../</code>를 지운 뒤 기준 폴더에 붙입니다.'
const FILES = new Map([
  [`${BASE}/notice.txt`, '가을 세미나 신청은 이번 주 금요일까지입니다.\n운영 메모(admin-notes.txt)는 자료실 옆의 private 폴더에 둡니다.'],
  [`${BASE}/rules.txt`, '동아리방 이용 규칙: 마지막으로 나가는 사람이 불을 끕니다.'],
  [`${BASE}/schedule.txt`, '수요일 19시 스터디, 금요일 18시 세미나.'],
  [`${BASE}/guide/join.txt`, '가입 안내: 학기 초에 신청서를 냅니다.'],
  ['/srv/club/members.csv', '이름,학번\n가상회원1,0000001\n가상회원2,0000002'],
  ['/srv/club/private/admin-notes.txt', `관리자 점검 메모: ${FLAG}`],
])
const LISTED = ['notice.txt', 'rules.txt', 'schedule.txt', 'guide/join.txt']

/** The lab's weakness: "../" is removed once, so what is left after the removal can form a new "../". */
const sanitize = (name) => name.replaceAll('../', '')

const DEFENSE = '<div class="win"><strong>방어</strong><ul>'
  + '<li>이름을 정규화(<code>path.normalize</code>·<code>resolve</code>)한 <strong>뒤에</strong> 결과가 기준 폴더 안인지 확인합니다. 기준 폴더 문자열로 시작하는지(<code>startsWith(base + "/")</code>)를 봅니다. 다듬기 전에 검사하거나, 지우기를 한 번만 하면 남은 글자가 새 <code>../</code>가 됩니다.</li>'
  + '<li>가장 안전한 방법은 <strong>허용 목록</strong>입니다. 내려받을 수 있는 이름을 미리 정해 두고, 그 밖의 이름은 거절합니다.</li>'
  + '<li>파일이 어디 있는지 알리는 오류 메시지는 최소한으로 하고, 서버 프로세스가 읽을 수 있는 폴더 자체도 줄입니다.</li></ul></div>'

/** The front page; `back` is the relative path to the lab's root from the page that shows it. */
function front(message = '', back = './') {
  return page('동아리 자료실', LEARN,
    `${message}<h2>내려받을 수 있는 자료</h2><ul>${LISTED.map((name) => `<li><a href="${back}download?name=${encodeURIComponent(name)}">${esc(name)}</a></li>`).join('')}</ul>`
    + `<h2>파일 이름으로 받기</h2><form method="get" action="${back}download"><p><label>파일 이름 <input type="text" name="name" maxlength="200" autocomplete="off"></label></p><button>받기</button></form>`
    + `<h2>안전한 받기</h2><form method="get" action="${back}safe/download"><p><label>파일 이름 <input type="text" name="name" maxlength="200" autocomplete="off"></label></p><button>안전하게 받기</button></form>`
    + '<p><small>자료는 <code>/srv/club/public</code> 폴더에 있습니다. 이 랩의 파일 시스템은 메모리 안의 가짜입니다.</small></p>')
}

serve(async (req, res, url) => {
  if (req.method !== 'GET') return notFound(res)
  if (url.pathname === '/') return send(res, 200, front())
  if (url.pathname === '/download' || url.pathname === '/safe/download') {
    const safe = url.pathname === '/safe/download'
    const back = home(url)
    const name = url.searchParams.get('name') ?? ''
    if (!name || name.length > MAX_NAME) return send(res, 400, front('<p>파일 이름은 1~200자입니다.</p>', back))
    // The defended version: no cleaning-up of the name, normalize, then require the result to be inside the base folder.
    const path = safe ? posix.resolve(BASE, name) : posix.join(BASE, sanitize(name))
    if (safe && !path.startsWith(`${BASE}/`)) return send(res, 403, front('<p>기준 폴더 밖의 파일은 받을 수 없습니다(정규화한 뒤 기준 폴더 안인지 확인합니다).</p>', back))
    const content = FILES.get(path)
    if (content === undefined) return send(res, 404, front('<p>그런 파일이 없습니다.</p>', back))
    const solved = content.includes(FLAG)
    return send(res, 200, page('내려받기', LEARN, `<p><small>읽은 파일: <code>${esc(path)}</code></small></p><pre>${esc(content)}</pre>${solved ? DEFENSE : ''}<p><a href="${back}">자료실로</a></p>`))
  }
  notFound(res)
})
