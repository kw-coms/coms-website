// 랩 7: SSRF. 링크 미리보기가 처음 주소만 검사하고, 리다이렉트는 다시 검사하지 않고 따라간다(가르치려는 약점은 이것 하나).
// 랩에는 네트워크가 없으므로 가짜 네트워크를 씁니다: 메모리 안의 호스트 표(Map)와 문서용 주소(RFC 5737)뿐입니다.
//   공개 구역 203.0.113.0/24: example.com, example.org, links.example.net
//   내부 구역 192.0.2.0/24: admin.lab, wiki.lab (서버 안에서만 닿는다고 봅니다)
import { FLAG, esc, notFound, page, send, serve } from '../_common/lab.mjs'

const MAX_URL = 300
const MAX_HOPS = 5
const MAX_SHOWN = 400
const LEARN = '서버가 사용자가 준 주소를 대신 가져올 때, 어디까지 가져가도 되는지를 서버가 어떻게 정하는지가 핵심입니다. 이 미리보기는 처음 주소가 내부 주소인지 검사하지만, 가져오는 도중에 만나는 주소는 검사하지 않습니다.'

const html = (title, text) => ({ status: 200, title, text })
const redirect = (location) => ({ status: 302, location })
const NOT_FOUND = { status: 404, title: '404', text: '없는 페이지입니다.' }

/** host -> { ip, pages: Map(path -> response, or (query) => response) }. The fake network: nothing else is reachable. */
const HOSTS = new Map([
  ['example.com', { ip: '203.0.113.10', pages: new Map([['/', html('Example Domain', '이 도메인은 문서의 예시로 쓰입니다.')], ['/about', html('소개', '동아리 소개 페이지의 예시입니다.')]]) }],
  ['example.org', { ip: '203.0.113.11', pages: new Map([['/', html('Example Organization', '공개된 예시 기관 페이지입니다.')]]) }],
  ['links.example.net', { ip: '203.0.113.13', pages: new Map([
    ['/', html('링크 이동 서비스', '외부 링크를 한 번 거쳐 가는 서비스입니다. 주소는 /out?to=목적지 입니다. /hop?n=숫자는 그 수만큼 이동한 뒤 example.com으로 보냅니다.')],
    ['/hop', (query) => { const n = Number(query.get('n') ?? ''); return Number.isInteger(n) && n >= 0 && n <= 20 ? redirect(n ? `/hop?n=${n - 1}` : 'http://example.com/') : NOT_FOUND }],
    ['/out', (query) => { const to = query.get('to') ?? ''; return to && to.length <= MAX_URL ? redirect(to) : NOT_FOUND }],
  ]) }],
  ['admin.lab', { ip: '192.0.2.10', pages: new Map([['/', html('내부 관리 콘솔', `내부망 전용 화면입니다. 관리자 메모: ${FLAG}`)]]) }],
  ['wiki.lab', { ip: '192.0.2.20', pages: new Map([['/', html('내부 위키', '내부망 전용 위키입니다. 개발 메모가 있습니다.')]]) }],
])
const BY_IP = new Map([...HOSTS.values()].map((host) => [host.ip, host]))
const isInternal = (ip) => ip.startsWith('192.0.2.')

/** Resolves a URL's host to a fake machine: a name from the host table, or an IPv4 address (the URL parser has normalized other spellings). */
function resolve(url) {
  const host = url.hostname.toLowerCase().replace(/\.$/, '')
  return HOSTS.get(host) ?? (/^\d+\.\d+\.\d+\.\d+$/.test(host) ? BY_IP.get(host) : undefined)
}

function parse(text) {
  if (text.length > MAX_URL) return { error: `주소는 ${MAX_URL}자까지입니다.` }
  let url
  try { url = new URL(text) } catch { return { error: '주소 형식이 올바르지 않습니다.' } }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { error: 'http, https 주소만 가져옵니다.' }
  if (url.username || url.password) return { error: '주소에 계정 정보를 넣을 수 없습니다.' }
  if (url.port && url.port !== (url.protocol === 'http:' ? '80' : '443')) return { error: '기본 포트가 아닌 곳에는 연결할 수 없습니다.' }
  return { url }
}

/**
 * The link preview. `strict` is the defended version: every hop is resolved and checked, not only the first.
 * The weak version checks the first address and then follows redirects as the server (which can reach the internal zone).
 */
function preview(text, strict) {
  const first = parse(text)
  if (first.error) return { error: first.error }
  let { url } = first
  for (let hop = 0; hop <= MAX_HOPS; hop += 1) {
    const machine = resolve(url)
    if (!machine) return { error: '그 주소를 찾을 수 없습니다(가짜 네트워크에 없는 호스트).' }
    if ((hop === 0 || strict) && isInternal(machine.ip)) return { error: `내부 주소(${machine.ip})라서 가져오지 않습니다${hop ? ` (${hop}번째 이동 주소)` : ''}.` }
    let response = machine.pages.get(url.pathname) ?? NOT_FOUND
    if (typeof response === 'function') response = response(url.searchParams)
    if (response.status !== 302) return { url, response }
    let target
    try { target = new URL(response.location, url).href } catch { return { error: '이동 주소가 올바르지 않습니다.' } }
    const next = parse(target)
    if (next.error) return { error: `이동 주소가 올바르지 않습니다: ${next.error}` }
    url = next.url
  }
  return { error: `이동이 ${MAX_HOPS}번을 넘었습니다.` }
}

const DEFENSE = '<div class="win"><strong>방어</strong><ul>'
  + '<li>가져올 수 있는 주소를 <strong>허용 목록</strong>(도메인)으로 제한합니다. 막을 주소를 나열하는 것보다 허용할 주소를 나열하는 쪽이 빠뜨릴 일이 적습니다.</li>'
  + '<li>호스트 이름을 <strong>실제 주소로 풀어서</strong> 내부 대역(사설 주소, 루프백, 링크 로컬)인지 검사합니다. 문자열로 비교하면 같은 주소의 다른 표기를 놓칩니다.</li>'
  + '<li><strong>리다이렉트를 따라가지 않거나</strong>, 따라간다면 <strong>이동할 때마다</strong> 같은 검사를 다시 합니다. 처음 주소만 검사하면 공개 페이지가 내부 주소로 보내는 길이 열립니다. 처음 화면의 <code>안전한 미리보기</code>가 이동마다 검사합니다.</li></ul></div>'

function front(message = '') {
  return page('링크 미리보기', LEARN,
    `${message}<p>링크를 붙여 넣으면 서버가 그 페이지의 제목과 첫 부분을 가져와 보여 줍니다. 서버가 가져오는 곳은 이 랩 안의 <strong>가짜 네트워크</strong>뿐입니다.</p>`
    + '<form method="get" action="preview"><p><label>주소 <input type="text" name="url" maxlength="300" value="https://example.com/" autocomplete="off"></label></p><button>미리보기</button></form>'
    + '<form method="get" action="preview"><input type="hidden" name="strict" value="1"><p><label>주소 <input type="text" name="url" maxlength="300" value="https://example.com/" autocomplete="off"></label></p><button>안전한 미리보기</button></form>'
    + '<h2>미리볼 수 있는 공개 페이지</h2><ul><li><code>https://example.com/</code></li><li><code>https://example.org/</code></li><li><code>https://links.example.net/</code></li></ul>'
    + '<p><small>내부망(<code>192.0.2.0/24</code>)에는 서버 안에서만 닿는 서비스(내부 관리 콘솔 <code>admin.lab</code>, 내부 위키 <code>wiki.lab</code>)가 있다고 봅니다. 주소는 모두 문서용 예시입니다.</small></p>')
}

serve(async (req, res, url) => {
  if (req.method !== 'GET') return notFound(res)
  if (url.pathname === '/') return send(res, 200, front())
  if (url.pathname === '/preview') {
    const result = preview(url.searchParams.get('url') ?? '', url.searchParams.get('strict') === '1')
    if (result.error) return send(res, 200, front(`<p>${esc(result.error)}</p>`))
    const { response } = result
    const solved = response.text.includes(FLAG)
    return send(res, 200, page('미리보기 결과', LEARN,
      `<p><small>가져온 주소: <code>${esc(result.url.href)}</code> (${response.status})</small></p><h2>${esc(response.title)}</h2><p>${esc(response.text.slice(0, MAX_SHOWN))}</p>${solved ? DEFENSE : ''}<p><a href="./">처음으로</a></p>`))
  }
  notFound(res)
})
