// The "관리자에게 내 페이지 보내기" judge: lists the requests an administrator's browser would send when it opens a submitted
// HTML page, using the shared HTML tokenizer (ctf-labs/_common/html.mjs) instead of searching for substrings.
//
// It judges ONLY a strict, documented subset (README.md). A form or script outside the subset is "not judged": it produces no
// request and `notes` says why in one line. That keeps every award a request a browser really sends; what a browser would send
// from a page outside the subset is a documented miss, never an award.
//   Page: no svg, math, template, base, iframe, frame, frameset, object, embed or table element, at most MAX_FORMS forms.
//   Form: method absent/get/post (ASCII case-insensitive, no trimming), enctype absent or urlencoded, a plain ASCII action,
//         only <input> (type absent/text/hidden/submit) and <button> (type absent/submit) controls, none of them disabled,
//         required, pattern, form=, on*, form*=, command(for) or named/identified "submit"; no nested form.
//   Sent: an administrator click on each submit button of a counted form (at most MAX_REQUESTS), and at most one script
//         submission: an inline classic script whose whole text is exactly one document.forms[N] / forms['name'] /
//         getElementById('id') .submit() call.
import { decodeReferences, tokenize } from '../_common/html.mjs'

export const PAGE_URL = 'https://club-fun.example/page.html'
const MAX_FORMS = 10
const MAX_CONTROLS = 200 // fields sent per form
const MAX_SEEN_CONTROLS = 1000 // controls read per form before it is not judged
const MAX_SCRIPTS = 20
const MAX_REQUESTS = 8
const MAX_NOTES = 8
export { MAX_CONTROLS, MAX_REQUESTS }

const REFUSED_TAGS = new Set(['svg', 'math', 'template', 'base', 'iframe', 'frame', 'frameset', 'object', 'embed', 'table'])
const OTHER_CONTROLS = new Set(['select', 'textarea', 'fieldset', 'output', 'meter', 'progress', 'img', 'keygen', 'datalist'])
const BAD_CONTROL_ATTRS = new Set(['disabled', 'required', 'pattern', 'form', 'command', 'commandfor', 'popovertarget', 'popovertargetaction', 'dirname', 'multiple', 'list', 'minlength'])
const BAD_FORM_ATTRS = new Set(['target', 'accept-charset', 'rel'])
const JS_TYPES = new Set(['text/javascript', 'application/javascript'])
const ONE = '(?:0|[1-9]\\d{0,2})'
const NAME = '[^\'"\\\\\\n\\r]{1,60}'
const SUBMIT_CALL = new RegExp(`^document\\.(?:forms\\[(${ONE})\\]|forms\\[(["'])(${NAME})\\2\\]|getElementById\\((["'])(${NAME})\\4\\))\\.submit\\(\\)\\s*;?$`)

const attr = (token, name) => token.attrs.find(([candidate]) => candidate === name)?.[1]
const has = (token, name) => token.attrs.some(([candidate]) => candidate === name)
const value = (token, name) => { const raw = attr(token, name); return raw === undefined ? undefined : decodeReferences(raw) }

/** Why this control or form is outside the subset, or null. `kind` is "form" or "control". */
function outside(token, kind) {
  for (const [name] of token.attrs) {
    if (/^on/.test(name)) return '이벤트 속성(on…)이 있음'
    if (kind === 'form' ? BAD_FORM_ATTRS.has(name) : BAD_CONTROL_ATTRS.has(name) || /^form[a-z]+$/.test(name)) return `${name} 속성이 있음`
  }
  return null
}

/** Reads the page once. Returns { forms, calls, notes, refused } where each form carries its own verdict (`why` is null when it is counted). */
function parse(html) {
  const forms = []
  const calls = []
  const notes = []
  const ids = new Map() // first element index per id
  const refs = new Set() // ids named by a form= attribute outside any form
  const note = (text) => { if (notes.length < MAX_NOTES) notes.push(text) }
  const tokens = tokenize(html)
  let current = null
  let scripts = 0
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]
    if (token.kind === 'end' && token.name === 'form') { current = null; continue }
    if (token.kind !== 'start') continue
    if (REFUSED_TAGS.has(token.name)) return { forms: [], calls: [], notes: [`페이지에 <${token.name}> 태그가 있어 관리자 봇이 이 페이지를 판정하지 않습니다.`], refused: true }
    const id = value(token, 'id')
    if (id !== undefined && !ids.has(id)) ids.set(id, index)
    if (token.name === 'form') {
      if (current) { current.why ??= '폼 안에 폼이 있음'; continue }
      if (forms.length >= MAX_FORMS) return { forms: [], calls: [], notes: [`폼이 ${MAX_FORMS}개를 넘어 관리자 봇이 이 페이지를 판정하지 않습니다.`], refused: true }
      const method = value(token, 'method')
      const enctype = value(token, 'enctype')
      const action = value(token, 'action')
      let why = outside(token, 'form')
      if (!why && method !== undefined && !/^(?:get|post)$/i.test(method)) why = 'method가 get·post가 아님(공백 포함)'
      if (!why && enctype !== undefined && enctype !== 'application/x-www-form-urlencoded') why = 'enctype이 urlencoded가 아님'
      if (!why && action !== undefined && !/^[\x21-\x7e]*$/.test(action)) why = 'action에 공백이나 ASCII가 아닌 글자가 있음'
      current = { token, id, name: value(token, 'name'), method: method?.toLowerCase() === 'post' ? 'POST' : 'GET', action, controls: [], at: index, why, number: forms.length }
      forms.push(current)
      continue
    }
    if (token.name === 'script') {
      scripts += 1
      if (scripts > MAX_SCRIPTS || !token.closed) continue
      const type = value(token, 'type')
      if (has(token, 'src') || has(token, 'nomodule') || has(token, 'language') || has(token, 'for') || has(token, 'event') || (type !== undefined && !JS_TYPES.has(type))) continue
      const call = SUBMIT_CALL.exec((token.text ?? '').trim())
      if (call) calls.push({ index, by: call[1] !== undefined ? ['index', Number(call[1])] : call[3] !== undefined ? ['name', call[3]] : ['id', call[5]] })
      continue
    }
    if (!current && (token.name === 'input' || token.name === 'button') && has(token, 'form')) refs.add(value(token, 'form'))
    if (!current) continue
    // Inside a form: anything that could change what is sent or whether it is sent puts the form outside the subset.
    if (value(token, 'id') === 'submit' || value(token, 'name') === 'submit') current.why ??= '이름이나 id가 submit인 요소가 있음'
    if (has(token, 'disabled') || attr(token, 'form') !== undefined) current.why ??= '비활성(disabled)이거나 form= 속성이 있음'
    if (OTHER_CONTROLS.has(token.name)) current.why ??= `<${token.name}> 컨트롤이 있음`
    if (token.name !== 'input' && token.name !== 'button') continue
    if (current.controls.length >= MAX_SEEN_CONTROLS) { current.why ??= '컨트롤이 너무 많음'; continue }
    const type = value(token, 'type')
    const allowed = token.name === 'input' ? [undefined, 'text', 'hidden', 'submit'] : [undefined, 'submit']
    current.why ??= outside(token, 'control') ?? (allowed.includes(type) ? null : `type=${type ?? ''} 컨트롤이 있음`)
    const kind = type ?? (token.name === 'input' ? 'text' : 'submit')
    const name = value(token, 'name')
    const fieldValue = value(token, 'value')
    if (token.name === 'input' && kind === 'text' && /[\r\n]/.test(fieldValue ?? '')) current.why ??= '글자 입력의 값에 줄바꿈이 있음'
    if (kind === 'hidden' && name === '_charset_') current.why ??= '_charset_ 숨은 입력이 있음'
    if (token.name === 'input' && kind === 'submit' && name && fieldValue === undefined) current.why ??= '이름이 있는 제출 입력에 value가 없음'
    current.controls.push({ token, kind, name, value: fieldValue, index, submits: kind === 'submit' })
  }
  for (const form of forms) if (!form.why && form.id !== undefined && refs.has(form.id)) form.why = '다른 컨트롤이 form= 속성으로 이 폼을 가리킴'
  for (const form of forms) if (form.why) note(`폼 ${form.number + 1}번은 단순한 폼이 아니어서(${form.why}) 판정하지 않았습니다.`)
  return { forms, calls, notes, ids }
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
  const { forms, calls, notes, ids } = parse(String(html))
  const requests = []
  const origin = new URL(pageUrl).origin
  const send = (form, submitter, limit) => {
    if (requests.length >= MAX_REQUESTS) return
    let url
    try { url = new URL(form.action ?? '', pageUrl) } catch { return }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return
    const body = new URLSearchParams(entries(form, submitter, limit)).toString()
    if (form.method === 'GET') url.search = body
    requests.push({ method: form.method, url: url.href, type: 'application/x-www-form-urlencoded', body: form.method === 'POST' ? body : '', origin })
  }
  const counted = forms.filter((form) => !form.why)
  for (const form of counted) {
    for (const control of form.controls) {
      if (requests.length >= MAX_REQUESTS) break
      if (control.submits) send(form, control, Infinity)
    }
  }
  if (calls.length > 1) notes.push('폼을 제출하는 스크립트가 둘 이상이라 스크립트 제출은 판정하지 않았습니다.')
  else if (calls.length === 1) {
    const [{ index, by: [kind, key] }] = calls
    let target
    if (kind === 'index') target = forms[key]
    else if (kind === 'id') target = ids.has(key) && ids.get(key) < index ? forms.find((form) => form.at === ids.get(key)) : undefined
    else { const named = forms.filter((form) => form.name === key || form.id === key); target = named.length === 1 ? named[0] : undefined }
    if (target && !target.why && target.at < index) send(target, null, index)
    else notes.push('스크립트가 제출하려는 폼을 판정할 수 없거나 판정 대상이 아닙니다.')
  }
  return { requests, notes }
}

/** The requests alone, for callers (and tests) that do not need the notes. */
export const submissions = (html, pageUrl = PAGE_URL) => judge(html, pageUrl).requests
