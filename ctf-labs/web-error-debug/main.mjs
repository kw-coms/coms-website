// 랩 8: 에러와 디버그 노출. 잘못된 요청에 디버그용 상세 오류 화면(스택, 설정 덤프)을 그대로 보여 준다(가르치려는 약점은 이것 하나).
// 점검 화면(/ops/console)은 서버가 시작할 때 만든 무작위 토큰이 있어야 열립니다. 토큰을 아는 길은 상세 오류 화면의 설정 덤프뿐입니다.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { FLAG, esc, home, notFound, page, send, serve } from '../_common/lab.mjs'

const LEARN = '오류가 났을 때 서버가 화면에 무엇을 보여 주는지가 핵심입니다. 이 서버는 개발할 때 쓰던 상세 오류 화면을 그대로 켜 둔 채 운영합니다.'
const OPS_TOKEN = randomBytes(18).toString('base64url')
const NOTICES = new Map([
  [1, ['가을 세미나 신청', '신청은 이번 주 금요일까지입니다.']],
  [2, ['동아리방 이용 안내', '마지막으로 나가는 사람이 불을 끕니다.']],
  [3, ['스터디 모집', '수요일 19시에 모입니다.']],
])
let reference = 0

class InvalidIdError extends Error { name = 'InvalidIdError' }

function parseId(raw) {
  if (!/^[0-9]{1,6}$/.test(raw)) throw new InvalidIdError(`id must be an integer: "${raw.slice(0, 40)}"`)
  return Number(raw)
}

/** The debug screen: the lab's weakness. A production error page says only that something went wrong. */
function verbose(error, request, back) {
  return page('오류 (디버그 모드)', LEARN,
    `<h2>${esc(error.name)}: ${esc(error.message)}</h2><h3>스택</h3><pre>${esc(
      'at parseId (/srv/club-app/src/notices/parse.js:18:11)\nat getNotice (/srv/club-app/src/notices/index.js:42:5)\nat handle (/srv/club-app/src/server.js:77:9)')}</pre>`
    + `<h3>요청</h3><pre>${esc(request)}</pre><h3>설정</h3><pre>${esc(
      `NODE_ENV=development\nDEBUG=true\nDB_URL=sqlite:///srv/club-app/data/club.db\nOPS_CONSOLE_PATH=/ops/console\nOPS_TOKEN=${OPS_TOKEN}`)}</pre>`
    + `<p><a href="${back}">처음으로</a></p>`)
}

const generic = (back) => {
  reference += 1
  return page('요청을 처리하지 못했습니다', LEARN, `<p>요청을 처리하지 못했습니다. 문제가 계속되면 오류 번호 <code>E-${reference % 100_000}</code>를 알려 주세요.</p><p><a href="${back}">처음으로</a></p>`)
}

const DEFENSE = '<div class="win"><strong>방어</strong><ul>'
  + '<li>운영에서는 <strong>일반화된 오류 화면</strong>만 보여 줍니다. 상세 내용(스택, 파일 경로, 설정)은 서버 로그에만 남기고, 화면에는 오류 번호 정도만 보여 줍니다. 처음 화면의 <code>안전한 공지 보기</code>가 이 방식입니다.</li>'
  + '<li><strong>비밀을 설정 덤프나 응답에 넣지 않습니다.</strong> 토큰, 키, 접속 정보는 환경에서 읽고 화면·로그에서 가립니다. 디버그 모드(<code>DEBUG</code>, <code>NODE_ENV</code>)가 운영에 켜져 있지 않은지 배포 때 확인합니다.</li>'
  + '<li>점검용 화면은 토큰 하나에 기대지 않고, 접근할 수 있는 네트워크와 사람을 제한합니다. 응답에는 필요한 최소한의 정보만 담습니다.</li></ul></div>'

function front(message = '') {
  return page('공지 보기', LEARN,
    `${message}<ul>${[...NOTICES].map(([id, [title]]) => `<li><a href="notice?id=${id}">${esc(title)}</a></li>`).join('')}</ul>`
    + '<form method="get" action="notice"><p><label>공지 번호 <input type="text" name="id" maxlength="40" autocomplete="off"></label></p><button>보기</button></form>'
    + '<form method="get" action="safe/notice"><p><label>공지 번호 <input type="text" name="id" maxlength="40" autocomplete="off"></label></p><button>안전한 공지 보기</button></form>')
}

function notice(url, safe) {
  const back = home(url)
  const raw = url.searchParams.get('id') ?? ''
  try {
    const found = NOTICES.get(parseId(raw))
    if (!found) return { status: 404, body: page('공지 없음', LEARN, `<p>그런 공지가 없습니다.</p><p><a href="${back}">처음으로</a></p>`) }
    return { status: 200, body: page(found[0], LEARN, `<p>${esc(found[1])}</p><p><a href="${back}">처음으로</a></p>`) }
  } catch (error) {
    if (!(error instanceof InvalidIdError)) throw error
    return { status: 400, body: safe ? generic(back) : verbose(error, `GET /notice?id=${raw.slice(0, 40)}`, back) }
  }
}

function sameToken(given) {
  const digest = (text) => createHash('sha256').update(text).digest()
  return timingSafeEqual(digest(given), digest(OPS_TOKEN))
}

serve(async (req, res, url) => {
  if (req.method !== 'GET') return notFound(res)
  if (url.pathname === '/') return send(res, 200, front())
  if (url.pathname === '/notice' || url.pathname === '/safe/notice') {
    const { status, body } = notice(url, url.pathname === '/safe/notice')
    return send(res, status, body)
  }
  if (url.pathname === '/ops/console') {
    if (!sameToken(url.searchParams.get('token') ?? '')) return send(res, 403, page('접근할 수 없음', LEARN, `<p>점검 화면에 들어갈 수 없습니다.</p><p><a href="${home(url)}">처음으로</a></p>`))
    return send(res, 200, page('점검 화면', LEARN, `<p>점검 메모: <code>${esc(FLAG)}</code></p>${DEFENSE}<p><a href="${home(url)}">처음으로</a></p>`))
  }
  notFound(res)
})
