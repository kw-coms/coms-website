// 랩 3: 객체 참조. 로그인한 회원인지는 이미 확인된 상태에서, 번호로 받은 메모가 그 회원의 것인지는 확인하지 않는다(약점은 이것 하나).
// 이 랩의 방문자는 항상 회원 '민수'(nginx가 인스턴스 소유자만 들여보냅니다). 목록은 올바르게 자기 메모만 보여 줍니다.
import { FLAG, esc, notFound, page, send, serve } from '../_common/lab.mjs'

const ME = '민수'
const LEARN = '번호만 알면 자료를 가져오는 주소에서, 서버가 "그 자료가 요청한 사람의 것인가"를 확인하지 않으면 생기는 문제를 봅니다.'
const OTHERS = ['지우', '하은', '도윤', '서연']
const TOPICS = ['스터디 준비물', '세미나 발표 순서', '장비 점검 기록', '회식 장소 후보', '프로젝트 일정', '동아리방 청소 당번']

// 40 toy notes, ids 1001..1040. The visitor owns exactly three, the administrator's maintenance note holds the flag,
// and the rest belong to the four other members.
const MINE = new Set([1003, 1011, 1024])
const NOTES = new Map()
for (let id = 1001; id <= 1040; id += 1) {
  const owner = MINE.has(id) ? ME : OTHERS[id % OTHERS.length]
  NOTES.set(id, { id, owner, title: `${TOPICS[id % TOPICS.length]} ${id}`, body: `${owner}의 연습용 메모입니다.` })
}
NOTES.set(1017, { id: 1017, owner: '관리자', title: '서버 점검 메모', body: `점검 확인 코드: ${FLAG}` })

const DEFENSE = '<div class="win"><strong>방어</strong><ul>'
  + '<li>자료를 돌려주기 전에 서버에서 <strong>소유자 검사</strong>를 합니다: <code>note.owner == 현재 로그인한 회원</code>이 아니면 거절합니다. 목록에서 안 보이게 하는 것은 검사가 아닙니다.</li>'
  + '<li>번호를 길고 무작위로 만들어도(추측하기 어렵게 해도) 소유자 검사를 대신할 수 없습니다. 주소가 새어 나가면 그대로 열립니다.</li>'
  + '<li>남의 자료는 "없는 자료"와 같은 응답(404)으로 답해, 자료의 존재 여부도 알려 주지 않습니다.</li></ul></div>'

serve(async (req, res, url) => {
  if (req.method !== 'GET') return notFound(res)
  if (url.pathname === '/') {
    const mine = [...NOTES.values()].filter((note) => note.owner === ME)
    return send(res, 200, page('내 메모', LEARN,
      `<p>${esc(ME)}님이 쓴 메모 ${mine.length}개</p><ul>${mine.map((note) => `<li><a href="note?id=${note.id}">${esc(note.title)}</a></li>`).join('')}</ul>`))
  }
  if (url.pathname === '/note') {
    const raw = url.searchParams.get('id') ?? ''
    const note = /^[0-9]{1,6}$/.test(raw) ? NOTES.get(Number(raw)) : undefined
    if (!note) return send(res, 404, page('메모 없음', LEARN, '<p>그런 메모가 없습니다.</p><p><a href="./">내 메모로</a></p>'))
    // The lab's weakness: nothing here compares note.owner with ME.
    const solved = note.body.includes(FLAG)
    return send(res, 200, page(note.title, LEARN,
      `<p><small>메모 번호 ${note.id}</small></p><p>${esc(note.body)}</p>${solved ? DEFENSE : ''}<p><a href="./">내 메모로</a></p>`))
  }
  notFound(res)
})
