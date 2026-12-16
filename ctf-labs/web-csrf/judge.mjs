// The "관리자에게 내 페이지 보내기" judge: lists the requests an administrator's browser would send when it opens a submitted
// HTML page, using the shared HTML tokenizer (ctf-labs/_common/html.mjs) instead of searching for substrings.
//
// It judges ONLY a very small, strict subset (README.md). A page outside it is "not judged": no request, and `notes` says why in
// one line. That keeps every award a request a browser really sends; what a browser would send from a page outside the subset is a
// documented miss, never an award. The page is judged only when ALL of these hold:
//   - exactly one <form>, and no svg, math, template, base, iframe, frame, frameset, object, embed or table element;
//   - at most one <script>: an inline classic script whose whole text is exactly document.forms[0].submit() (and an optional ";");
//   - no on* attribute, no form= attribute, and no id or name on anything but the form's own <input>/<button> controls (name only);
//   - at most MAX_CONTROLS named fields;
//   - the form: method absent/get/post (ASCII case-insensitive, no trimming), enctype absent or urlencoded, a plain ASCII action,
//     only <input> (type absent/text/hidden/submit) and <button> (type absent/submit) controls, none of them disabled, required,
//     pattern, form*=, command(for), or named "submit"; no other control or fieldset-like element.
// Sent: an administrator click on each submit button (at most MAX_REQUESTS), and the script's one submission.
import { decodeReferences, tokenize } from '../_common/html.mjs'

export const PAGE_URL = 'https://club-fun.example/page.html'
const MAX_CONTROLS = 200 // named fields in the form
const MAX_REQUESTS = 8
export { MAX_CONTROLS, MAX_REQUESTS }

const REFUSED_TAGS = new Set(['svg', 'math', 'template', 'base', 'iframe', 'frame', 'frameset', 'object', 'embed', 'table'])
const OTHER_CONTROLS = new Set(['select', 'textarea', 'fieldset', 'output', 'meter', 'progress', 'img', 'keygen', 'datalist'])
const BAD_CONTROL_ATTRS = new Set(['disabled', 'required', 'pattern', 'command', 'commandfor', 'popovertarget', 'popovertargetaction', 'dirname', 'multiple', 'list', 'minlength'])
const BAD_FORM_ATTRS = new Set(['target', 'accept-charset', 'rel'])
const JS_TYPES = new Set(['text/javascript', 'application/javascript'])
const SUBMIT_CALL = /^document\.forms\[0\]\.submit\(\)\s*;?$/

const attr = (token, name) => token.attrs.find(([candidate]) => candidate === name)?.[1]
const has = (token, name) => token.attrs.some(([candidate]) => candidate === name)
const value = (token, name) => { const raw = attr(token, name); return raw === undefined ? undefined : decodeReferences(raw) }
const refuse = (note) => ({ form: null, scripted: null, notes: [note] })

/** Why this control or form is outside the subset, or null. `kind` is "form" or "control". */
function outside(token, kind) {
  for (const [name] of token.attrs) {
    if (kind === 'form' ? BAD_FORM_ATTRS.has(name) : BAD_CONTROL_ATTRS.has(name) || /^form[a-z]+$/.test(name)) return `${name} 속성이 있음`
  }
  return null
}

/** Reads the page once. Returns { form, scripted, notes }: the one counted form (null when the page is not judged) and the token index of its script, if any. */
function parse(html) {
  const tokens = tokenize(html)
  let form = null
  let scripted = null
  let scripts = 0
  let inForm = false
  let named = 0
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]
    if (token.kind === 'end' && token.name === 'form') { inForm = false; continue }
    if (token.kind !== 'start') continue
    if (REFUSED_TAGS.has(token.name)) return refuse(`페이지에 <${token.name}> 태그가 있어 관리자 봇이 이 페이지를 판정하지 않습니다.`)
    for (const [name] of token.attrs) {
      if (/^on/.test(name)) return refuse('on… 이벤트 속성이 있어 관리자 봇이 이 페이지를 판정하지 않습니다.')
      if (name === 'form') return refuse('form= 속성이 있어 관리자 봇이 이 페이지를 판정하지 않습니다.')
      if (name === 'id' || (name === 'name' && !(inForm && (token.name === 'input' || token.name === 'button')))) return refuse('폼의 컨트롤이 아닌 요소에 id나 name이 있어 관리자 봇이 이 페이지를 판정하지 않습니다.')
    }
    if (token.name === 'script') {
      scripts += 1
      const type = value(token, 'type')
      const plain = token.closed && !has(token, 'src') && !has(token, 'nomodule') && !has(token, 'language') && !has(token, 'for') && !has(token, 'event') && (type === undefined || JS_TYPES.has(type))
      if (scripts > 1 || !plain || !SUBMIT_CALL.test((token.text ?? '').trim())) return refuse('스크립트는 document.forms[0].submit() 한 줄 하나만 이해하므로 관리자 봇이 이 페이지를 판정하지 않습니다.')
      scripted = index
      continue
    }
    if (token.name === 'form') {
      if (form) return refuse('폼이 둘 이상이라 관리자 봇이 이 페이지를 판정하지 않습니다.')
      const method = value(token, 'method')
      const enctype = value(token, 'enctype')
      const action = value(token, 'action')
      let why = outside(token, 'form')
      if (!why && method !== undefined && !/^(?:get|post)$/i.test(method)) why = 'method가 get·post가 아님(공백 포함)'
      if (!why && enctype !== undefined && enctype !== 'application/x-www-form-urlencoded') why = 'enctype이 urlencoded가 아님'
      if (!why && action !== undefined && !/^[\x21-\x7e]*$/.test(action)) why = 'action에 공백이나 ASCII가 아닌 글자가 있음'
      form = { token, method: method?.toLowerCase() === 'post' ? 'POST' : 'GET', action, controls: [], at: index, why }
      inForm = true
      continue
    }
    if (!inForm) {
      if (token.name === 'input' || token.name === 'button') return refuse('폼 밖의 컨트롤이 있어 관리자 봇이 이 페이지를 판정하지 않습니다.')
      continue
    }
    // Inside the form: anything that could change what is sent or whether it is sent puts the page outside the subset.
    if (has(token, 'disabled')) form.why ??= '비활성(disabled) 요소가 있음'
    if (OTHER_CONTROLS.has(token.name)) form.why ??= `<${token.name}> 컨트롤이 있음`
    if (token.name !== 'input' && token.name !== 'button') continue
    const type = value(token, 'type')
    const allowed = token.name === 'input' ? [undefined, 'text', 'hidden', 'submit'] : [undefined, 'submit']
    form.why ??= outside(token, 'control') ?? (allowed.includes(type) ? null : `type=${type ?? ''} 컨트롤이 있음`)
    const kind = type ?? (token.name === 'input' ? 'text' : 'submit')
    const name = value(token, 'name')
    const fieldValue = value(token, 'value')
    if (name !== undefined) named += 1
    if (named > MAX_CONTROLS) return refuse(`이름 있는 컨트롤이 ${MAX_CONTROLS}개를 넘어 관리자 봇이 이 페이지를 판정하지 않습니다.`)
    if (name === 'submit') form.why ??= '이름이 submit인 컨트롤이 있음'
    if (token.name === 'input' && kind === 'text' && /[\r\n]/.test(fieldValue ?? '')) form.why ??= '글자 입력의 값에 줄바꿈이 있음'
    if (kind === 'hidden' && name === '_charset_') form.why ??= '_charset_ 숨은 입력이 있음'
    if (token.name === 'input' && kind === 'submit' && name && fieldValue === undefined) form.why ??= '이름이 있는 제출 입력에 value가 없음'
    form.controls.push({ token, kind, name, value: fieldValue, index, submits: kind === 'submit' })
  }
  if (!form) return refuse('폼이 없어 관리자 봇이 이 페이지를 판정하지 않습니다.')
  if (form.why) return refuse(`폼이 단순한 폼이 아니어서(${form.why}) 관리자 봇이 이 페이지를 판정하지 않습니다.`)
  return { form, scripted, notes: [] }
}

/** The fields a form sends: named text and hidden inputs as of `limit` (a script runs while the page is still parsing), then the clicked button. */
function entries(form, submitter, limit) {
  const out = []
  for (const control of form.controls) {
    if (control.index >= limit || out.length >= MAX_CONTROLS) break
    if (!control.name) continue
    if (control === submitter) out.push([control.name, control.value ?? ''])
    else if (!control.submits) out.push([control.name, control.value ?? ''])
  }
  return out
}

/**
 * Judges a page. `requests` are what the administrator's browser sends, with a resolved absolute URL:
 * { method, url, type, body, origin }; `notes` are one-line reasons for what was not judged.
 */
export function judge(html, pageUrl = PAGE_URL) {
  const { form, scripted, notes } = parse(String(html))
  const requests = []
  if (!form) return { requests, notes }
  const origin = new URL(pageUrl).origin
  const send = (submitter, limit) => {
    let url
    try { url = new URL(form.action ?? '', pageUrl) } catch { return }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return
    const body = new URLSearchParams(entries(form, submitter, limit)).toString()
    if (form.method === 'GET') url.search = body
    requests.push({ method: form.method, url: url.href, type: 'application/x-www-form-urlencoded', body: form.method === 'POST' ? body : '', origin })
  }
  for (const control of form.controls) {
    if (requests.length >= MAX_REQUESTS) break
    if (control.submits) send(control, Infinity)
  }
  if (scripted !== null && form.at < scripted && requests.length < MAX_REQUESTS) send(null, scripted)
  return { requests, notes }
}

/** The requests alone, for callers (and tests) that do not need the notes. */
export const submissions = (html, pageUrl = PAGE_URL) => judge(html, pageUrl).requests
