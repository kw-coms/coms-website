// 랩 13: 소스맵. 배포한 번들(app.min.js)은 압축되어 있지만 그 옆에 소스맵(app.min.js.map, sourcesContent 포함)이 공개되어 있고,
// 원본에만 남은 운영진 화면은 권한을 확인하지 않는다(가르치려는 약점은 소스맵 공개와 그 화면의 권한 검사 빠짐이 만드는 한 가지 길).
// 운영진 화면의 주소는 인스턴스마다 무작위라 소스맵을 읽어야만 알 수 있습니다.
import { randomBytes } from 'node:crypto'
import { FLAG, esc, home, notFound, page, send, serve } from '../_common/lab.mjs'

const LEARN = '배포한 JavaScript 옆에 소스맵(.map)이 함께 공개되면, 압축하면서 지워진 원본 코드와 주석이 그대로 보입니다. 메뉴에 없는 화면이 서버에서 권한을 확인하는지도 함께 봅니다.'
const STAFF_PATH = `staff/${randomBytes(6).toString('hex')}/export`

// The original sources. The production build drops the DEV block and every comment, so the bundle never names the staff page.
const SOURCES = {
  'src/menu.js': '// 위쪽 메뉴. 운영진 화면은 회원에게 보이지 않게 메뉴에 넣지 않았습니다.\n'
    + "export const MENU = [\n  { title: '공지', path: '#notices' },\n  { title: '동아리 소개', path: '#about' },\n]\n\n"
    + '// 개발 서버에서만 운영진 화면을 메뉴에 붙입니다(배포 빌드에서는 이 블록이 빠집니다).\n'
    + '// 운영진 로그인 확인은 나중에 붙이기로 했습니다. 지금은 주소를 아는 사람만 들어옵니다.\n'
    + `if (import.meta.env.DEV) {\n  MENU.push({ title: '회원 명단 내보내기 (운영진)', path: '${STAFF_PATH}' })\n}\n`,
  'src/notices.js': '/** 검색어가 제목에 들어 있는 공지만 보입니다. */\nexport function filterNotices(items, query) {\n'
    + "  const needle = query.trim().toLowerCase()\n  for (const item of items) item.hidden = needle !== '' && !item.textContent.toLowerCase().includes(needle)\n}\n",
  'src/main.js': "import { MENU } from './menu.js'\nimport { filterNotices } from './notices.js'\n\n"
    + "const input = document.getElementById('q')\nconst items = [...document.querySelectorAll('#notices li')]\n"
    + "input.addEventListener('input', () => filterNotices(items, input.value))\n"
    + "document.getElementById('menu').append(...MENU.map(({ title, path }) => {\n  const link = document.createElement('a')\n"
    + '  link.href = path\n  link.textContent = title\n  return link\n}))\n',
}
const BUNDLE = '(()=>{const e=[{title:"공지",path:"#notices"},{title:"동아리 소개",path:"#about"}];'
  + 'function t(e,t){const n=t.trim().toLowerCase();for(const o of e)o.hidden=n!==""&&!o.textContent.toLowerCase().includes(n)}'
  + 'const n=document.getElementById("q"),o=[...document.querySelectorAll("#notices li")];n.addEventListener("input",()=>t(o,n.value)),'
  + 'document.getElementById("menu").append(...e.map(({title:e,path:t})=>{const n=document.createElement("a");return n.href=t,n.textContent=e,n}))})();\n'
  + '//# sourceMappingURL=app.min.js.map\n'
// Source map v3. One segment per module start is enough for a browser to list the original files with their text.
const MAP = JSON.stringify({ version: 3, file: 'app.min.js', sources: Object.keys(SOURCES), sourcesContent: Object.values(SOURCES), names: [], mappings: 'MACA,sECAA,0HCEA' })

const NOTICES = ['12월 세미나는 금요일 저녁 7시입니다', '알고리즘 스터디 3기를 모집합니다', '동아리방 청소 당번표가 바뀌었습니다', '해커톤 사진을 앨범에 올렸습니다', '장비 대여 규칙을 고쳤습니다']
const MEMBERS = [['지우', '2099100101', '회원'], ['하은', '2099100102', '회원'], ['도윤', '2099100103', '운영진'], ['민수', '2099100104', '회원'], ['서연', '2099100105', '회장']]

const DEFENSE = '<div class="win"><strong>방어</strong><ul>'
  + '<li>운영 서버에는 소스맵을 <strong>공개하지 않습니다</strong>. 오류 추적에 필요하면 오류 수집 서비스에만 올리거나 내부망에서만 받게 합니다. <code>sourcesContent</code>에는 주석까지 원본이 그대로 들어 있습니다.</li>'
  + '<li>메뉴에서 숨긴 화면도 주소만 알면 열립니다. 운영진 화면은 <strong>서버에서 로그인과 권한을 확인</strong>합니다. 숨김은 접근 통제가 아닙니다.</li>'
  + '<li>주소, 키, 내부 메모 같은 비밀은 클라이언트 코드에 넣지 않습니다. 압축과 난독화는 보호가 아닙니다.</li></ul></div>'

function front() {
  return page('동아리 공지', LEARN,
    '<style>#menu{display:flex;gap:1rem;margin:.5rem 0}</style><nav id="menu" aria-label="메뉴"></nav>'
    + '<p><label>공지 검색 <input type="text" id="q" autocomplete="off"></label></p>'
    + `<h2 id="notices-title">공지</h2><ul id="notices">${NOTICES.map((text) => `<li>${esc(text)}</li>`).join('')}</ul>`
    + '<h2 id="about">동아리 소개</h2><p>함께 공부하고 만드는 컴퓨터 동아리입니다. 이 화면의 메뉴와 검색은 <a href="app.min.js"><code>app.min.js</code></a>(배포 빌드)가 그립니다.</p>'
    + '<script src="app.min.js" defer></script>')
}

serve(async (req, res, url) => {
  if (req.method !== 'GET') return notFound(res)
  if (url.pathname === '/') return send(res, 200, front())
  if (url.pathname === '/app.min.js') return send(res, 200, BUNDLE, 'text/javascript; charset=utf-8')
  if (url.pathname === '/app.min.js.map') return send(res, 200, MAP, 'application/json; charset=utf-8')
  // The lab's weakness: the staff page checks nothing; it trusts that nobody knows its address.
  if (url.pathname === `/${STAFF_PATH}`) {
    return send(res, 200, page('회원 명단 내보내기 (운영진)', LEARN,
      `<table><tr><th>이름</th><th>학번</th><th>역할</th></tr>${MEMBERS.map((row) => `<tr>${row.map((cell) => `<td>${esc(cell)}</td>`).join('')}</tr>`).join('')}</table>`
      + `<div class="win"><strong>운영진 확인 코드</strong>: <code>${esc(FLAG)}</code></div>${DEFENSE}<p><a href="${home(url)}">처음으로</a></p>`))
  }
  notFound(res)
})
