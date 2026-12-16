// 랩 1: 검색창 입력 처리. 검색어를 화면에 되돌릴 때 이스케이프하지 않는다(가르치려는 약점은 이것 하나).
import { FLAG, esc, notFound, page, readForm, send, serve } from '../_common/lab.mjs'
import { executingContexts } from './judge.mjs'

const MAX_QUERY = 200
const NOTICES = ['동아리방 이용 시간 안내', '가을 세미나 신청', '스터디 모집 공고', '장비 대여 규칙']
const LEARN = '입력이 화면에 되돌아올 때 어떤 자리(본문, 속성)에 들어가는지에 따라 이스케이프가 달라야 합니다. 이 검색창은 입력을 그대로 되돌립니다.'

/** The search page. `q` goes into the page as it is: that is this lab's one weakness. */
function search(q) {
  const hits = NOTICES.filter((title) => title.includes(q))
  return page('공지 검색', LEARN,
    `<form method="get" action="./"><label>검색어 <input type="text" name="q" value="${q}"></label> <button>검색</button></form>`
    + `<p>검색어 ${q}에 맞는 공지 ${hits.length}건</p><ul>${hits.map((title) => `<li>${esc(title)}</li>`).join('')}</ul>`
    + '<h2>관리자에게 링크 보내기</h2>'
    + '<p>검색어를 보내면 관리자가 이 검색 화면을 열어 봅니다. 관리자 화면에서 그 검색어가 <strong>코드로 실행되는 자리</strong>'
    + '(script 요소, 이벤트 속성, javascript: 주소)에 들어가면, 관리자 메모를 읽을 수 있다고 봅니다.</p>'
    + '<form method="post" action="report"><label>보낼 검색어 <input type="text" name="q" maxlength="200"></label> <button>관리자에게 보내기</button></form>')
}

const DEFENSE = '<div class="win"><strong>방어</strong><ul>'
  + '<li>출력하는 자리마다 이스케이프합니다. 본문은 <code>&amp; &lt; &gt;</code>, 따옴표 속성은 여기에 <code>&quot; &#39;</code>도 바꿉니다. 템플릿 엔진의 자동 이스케이프를 끄지 않습니다.</li>'
  + '<li>CSP에서 <code>script-src</code>에 <code>unsafe-inline</code>을 빼고 nonce나 외부 파일만 허용하면, 이스케이프를 빠뜨려도 끼어든 스크립트가 실행되지 않습니다.</li>'
  + '<li>사용자 입력으로 URL을 만들 때는 허용한 스킴(<code>https:</code>)인지 확인합니다.</li></ul></div>'

async function report(req, res) {
  const form = await readForm(req, res, 1024)
  if (!form) return
  const q = form.get('q') ?? ''
  if (q.length > MAX_QUERY) return send(res, 400, page('검색어가 깁니다', LEARN, `<p>검색어는 ${MAX_QUERY}자까지 보낼 수 있습니다.</p><p><a href="./">돌아가기</a></p>`))
  // The admin opens the same page. Its template has no script of its own, so any executing context comes from `q`.
  const html = search(q)
  const found = executingContexts(html)
  const view = esc(html.length > 3000 ? `${html.slice(0, 3000)}…` : html)
  const verdict = found.length
    ? `<div class="win"><strong>관리자 화면에서 입력이 코드로 실행되는 자리에 들어갔습니다.</strong> 관리자 메모: <code>${esc(FLAG)}</code></div>${DEFENSE}`
    : '<p>관리자 화면에서 입력은 글자로만 표시됐고 실행되는 자리에 들어가지 않았습니다.</p>'
  send(res, 200, page('관리자 확인 결과', LEARN, `${verdict}<h2>관리자가 받은 화면 소스</h2><pre>${view}</pre><p><a href="./">돌아가기</a></p>`))
}

serve(async (req, res, url) => {
  if (url.pathname === '/' && req.method === 'GET') {
    const q = url.searchParams.get('q') ?? ''
    if (q.length > MAX_QUERY) return send(res, 400, page('검색어가 깁니다', LEARN, `<p>검색어는 ${MAX_QUERY}자까지입니다.</p><p><a href="./">돌아가기</a></p>`))
    return send(res, 200, search(q))
  }
  if (url.pathname === '/report' && req.method === 'POST') return report(req, res)
  notFound(res)
})
