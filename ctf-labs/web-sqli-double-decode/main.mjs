// 랩 11: 두 번 풀리는 검색어. 따옴표 필터는 받은 검색어를 한 번 본 뒤 통과시키고, 앱은 그 뒤에 검색어를 한 번 더
// 퍼센트 디코딩해서 SQL 문자열에 이어 붙인다(가르치려는 약점은 이것 하나, logic.mjs). 검사한 값과 쓰는 값이 다르다.
import { FLAG, esc, notFound, page, send, serve } from '../_common/lab.mjs'
import { MAX_TERM, openBoard } from './logic.mjs'

const LEARN = '입력을 검사한 뒤에 다시 디코딩하면, 검사한 값과 실제로 쓰는 값이 달라집니다. 그 값이 SQL 문장의 일부가 될 때 생기는 문제를 봅니다.'
const board = openBoard(FLAG)
const MAX_SHOWN = 300

const DEFENSE = '<div class="win"><strong>방어</strong><ul>'
  + '<li><strong>파라미터 바인딩(준비된 질의)</strong>이 진짜 방어입니다: <code>title LIKE \'%\' || ? || \'%\'</code>. 값은 어떤 글자가 들어 있어도 SQL이 아니라 값으로만 쓰입니다. 처음 화면의 <code>안전한 검색</code>이 이 방식입니다.</li>'
  + '<li>디코딩은 <strong>정확히 한 번</strong>, 검사보다 먼저 합니다(정규화한 뒤 검사). 검사한 뒤에 값을 다시 바꾸면 검사는 다른 값을 본 셈입니다.</li>'
  + '<li>따옴표를 막는 필터는 방어가 아닙니다. 인코딩, 다른 따옴표 표기, 숫자 자리처럼 따옴표가 필요 없는 자리가 늘 남습니다.</li></ul></div>'

function front(message = '') {
  return page('동아리 게시판 검색', LEARN,
    `${message}<p>공개된 글의 제목에서 검색합니다. 보안 담당자가 SQL 주입을 막으려고 <strong>따옴표가 든 검색어를 거절하는 필터</strong>를 달았습니다.</p>`
    + `<form method="get" action="search"><p><label>검색어 <input type="text" name="q" maxlength="${MAX_TERM}" autocomplete="off"></label></p><button>검색</button></form>`
    + `<form method="get" action="search"><input type="hidden" name="safe" value="1"><p><label>검색어 <input type="text" name="q" maxlength="${MAX_TERM}" autocomplete="off"></label></p><button>안전한 검색</button></form>`
    + '<p><small>예전 게시판의 검색 링크는 검색어를 두 번 인코딩해 보냈습니다. 그 링크도 열리도록, 이 게시판은 받은 검색어에 퍼센트 표기(%XX)가 남아 있으면 한 번 더 풀어서 검색합니다.</small></p>')
}

serve(async (req, res, url) => {
  if (req.method !== 'GET') return notFound(res)
  if (url.pathname === '/') return send(res, 200, front())
  if (url.pathname === '/search') {
    const received = url.searchParams.get('q') ?? ''
    const result = url.searchParams.get('safe') === '1' ? board.safeSearch(received) : board.search(received)
    if (result.error) return send(res, 200, front(`<p>${esc(result.error)}</p>`))
    // Solved only when the flag is in what the page shows: either field, after the cut to MAX_SHOWN.
    const solved = result.rows.some((row) => [row.title, row.body].some((text) => String(text).slice(0, MAX_SHOWN).includes(FLAG)))
    const list = result.rows.length
      ? `<ul>${result.rows.map((row) => `<li><strong>${esc(row.title.slice(0, MAX_SHOWN))}</strong><br>${esc(row.body.slice(0, MAX_SHOWN))}</li>`).join('')}</ul>`
      : '<p>찾은 글이 없습니다.</p>'
    return send(res, 200, page('검색 결과', LEARN, `<p>검색어 <code>${esc(result.term)}</code>: ${result.rows.length}개</p>${list}${solved ? DEFENSE : ''}<p><a href="./">처음으로</a></p>`))
  }
  notFound(res)
})
