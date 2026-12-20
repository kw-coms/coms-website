// 랩 10: 청구서 API. 청구서 번호는 무작위 UUID이고 화면(HTML)은 소유자를 올바르게 검사하지만, 같은 자료를 주는 JSON API는
// 소유자를 검사하지 않는다(가르치려는 약점은 이것 하나). 번호는 회계 활동 내보내기(CSV)처럼 평범한 기능을 통해 밖으로 나간다.
// 방문자는 항상 회원 '민수'(nginx가 인스턴스 소유자만 들여보냅니다).
import { randomUUID } from 'node:crypto'
import { FLAG, esc, home, notFound, page, send, serve } from '../_common/lab.mjs'

const ME = '민수'
const LEARN = '자료 번호를 추측하기 어렵게(무작위 UUID) 만들면 안전할까요? 번호가 다른 기능을 통해 새어 나갈 때, 서버가 "이 자료가 요청한 사람의 것인가"를 모든 입구에서 확인하는지가 핵심입니다.'
const ID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const PAGE_ROUTE = new RegExp(`^/invoices/(${ID})$`)
const API_ROUTE = new RegExp(`^/api/invoices/(${ID})$`)

// The invoices, with fresh random ids per instance. The administrator's one carries the flag; the visitor owns three.
const INVOICES = new Map()
const ACTIVITY = [] // [day, member, action, invoice]: the treasurer's activity log, fixed at start
const add = (owner, title, amount, memo, day, action) => {
  const invoice = { id: randomUUID(), owner, title, amount, memo }
  INVOICES.set(invoice.id, invoice)
  ACTIVITY.push([day, owner, action, invoice])
}
add('지우', '세미나 간식비', 42_000, '영수증 2장 첨부', '12-02', '청구서를 올렸습니다')
add(ME, '12월 회비', 20_000, '계좌 이체 완료', '12-03', '청구서를 올렸습니다')
add('하은', '스터디 교재', 31_500, '알고리즘 스터디 4권', '12-05', '청구서를 올렸습니다')
add('관리자', '서버 호스팅비 정산', 88_000, `정산 확인 코드: ${FLAG}`, '12-06', '청구서를 처리했습니다')
add(ME, '해커톤 티셔츠', 15_000, '사이즈 L', '12-09', '청구서를 올렸습니다')
add('도윤', '대회 참가비', 50_000, '팀 3명', '12-11', '청구서를 올렸습니다')
add('지우', '동아리방 비품', 23_800, '멀티탭, 케이블', '12-14', '청구서를 올렸습니다')
add(ME, '스터디 간식비', 12_400, '편의점 영수증', '12-16', '청구서를 올렸습니다')
ACTIVITY.sort(([a], [b]) => (a < b ? 1 : -1))

const won = (amount) => `${String(amount).replace(/\B(?=(\d{3})+$)/g, ',')}원`
const json = (res, status, value) => send(res, status, JSON.stringify(value, null, 2), 'application/json; charset=utf-8')
const csvCell = (text) => `"${String(text).replaceAll('"', '""')}"`

const DEFENSE = [
  '모든 입구(HTML 화면, JSON API, 내보내기)에서 같은 소유자 검사를 합니다: invoice.owner가 현재 로그인한 회원이 아니면 없는 자료와 같은 404로 답합니다.',
  '무작위 UUID는 추측을 어렵게 할 뿐 접근 통제가 아닙니다. 번호는 로그, 내보내기, 공유 링크, Referer로 새어 나갑니다.',
  '권한 검사를 화면마다 따로 쓰지 말고 자료를 꺼내는 한 곳(서비스나 저장소 계층)에 두면 새 API가 검사를 빠뜨리지 않습니다.',
]

function front() {
  const mine = [...INVOICES.values()].filter((invoice) => invoice.owner === ME)
  return page('동아리 회계 청구서', LEARN,
    `<p>${esc(ME)}님이 올린 청구서 ${mine.length}개</p><ul>${mine.map((invoice) => `<li><a href="invoices/${invoice.id}">${esc(invoice.title)}</a> (${won(invoice.amount)})</li>`).join('')}</ul>`
    + '<p>청구서 번호는 추측할 수 없는 무작위 UUID입니다.</p><p><a href="activity">동아리 회계 활동 보기</a></p>')
}

function activity() {
  return page('동아리 회계 활동', LEARN,
    `<p>회원들이 최근에 올리고 처리한 청구서입니다. 회비가 어떻게 쓰이는지 모두가 볼 수 있게 공개합니다.</p><ul>${ACTIVITY.map(([day, member, action, invoice]) => `<li>${day} ${esc(member)}님이 ${esc(action)}: ${esc(invoice.title)}</li>`).join('')}</ul>`
    + '<p><a href="activity.csv">CSV로 내보내기</a> <small>(회계 담당자가 장부와 맞춰 볼 때 씁니다)</small></p><p><a href="./">내 청구서로</a></p>')
}

serve(async (req, res, url) => {
  if (req.method !== 'GET') return notFound(res)
  if (url.pathname === '/') return send(res, 200, front())
  if (url.pathname === '/activity') return send(res, 200, activity())
  if (url.pathname === '/activity.csv') {
    const rows = [['date', 'member', 'action', 'invoice_id'], ...ACTIVITY.map(([day, member, action, invoice]) => [day, member, action, invoice.id])]
    return send(res, 200, `${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`, 'text/csv; charset=utf-8')
  }
  const pageMatch = PAGE_ROUTE.exec(url.pathname)
  if (pageMatch) {
    const invoice = INVOICES.get(pageMatch[1])
    // The HTML page checks the owner, as it should.
    if (!invoice || invoice.owner !== ME) return send(res, 404, page('청구서 없음', LEARN, `<p>그런 청구서가 없습니다.</p><p><a href="${home(url)}">내 청구서로</a></p>`))
    return send(res, 200, page(invoice.title, LEARN,
      `<p><small>청구서 번호 ${invoice.id}</small></p><p>올린 회원: ${esc(invoice.owner)}</p><p>금액: ${won(invoice.amount)}</p><p>메모: ${esc(invoice.memo)}</p>`
      + `<p><a href="${home(url)}api/invoices/${invoice.id}">JSON으로 보기</a> <small>(회계 앱이 쓰는 API)</small></p><p><a href="${home(url)}">내 청구서로</a></p>`))
  }
  const apiMatch = API_ROUTE.exec(url.pathname)
  if (apiMatch) {
    const invoice = INVOICES.get(apiMatch[1])
    if (!invoice) return json(res, 404, { error: 'not found' })
    // The lab's weakness: the API answers any invoice whose id it is given; nothing compares invoice.owner with ME.
    const solved = invoice.memo.includes(FLAG)
    return json(res, 200, { id: invoice.id, owner: invoice.owner, title: invoice.title, amount: invoice.amount, memo: invoice.memo, ...(solved ? { 방어: DEFENSE } : {}) })
  }
  notFound(res)
})
