// The "관리자에게 내 페이지 보내기" judge: lists the requests an administrator's browser would send when it opens a submitted
// HTML page, using the shared HTML tokenizer (ctf-labs/_common/html.mjs) instead of searching for substrings.
// What counts is what a browser really does with a form: the page's URL and <base href> decide where a relative action goes,
// the method and encoding come from the form (or from the clicked button's formmethod/formenctype/formaction), only successful
// controls are sent (named, not disabled, checked when a checkbox or radio), and a form is sent when the administrator
// clicks one of its submit buttons or when a script submits it as the page is parsed. The known gaps are listed in README.md.
import { decodeReferences, tokenize } from '../_common/html.mjs'

export const PAGE_URL = 'https://club-fun.example/page.html'
const MAX_FORMS = 10
const MAX_CONTROLS = 200
const MAX_REQUESTS = 8
const CONTROLS = new Set(['input', 'textarea', 'select', 'button'])
const NOT_SENT = new Set(['submit', 'image', 'button', 'reset', 'file'])
// Only the whole text of a script that is exactly one of these calls is understood; any other script is not run.
const SUBMIT_CALL = /^(?:document\.forms\[(\d{1,3})\]|document\.forms\[(["'])([\w-]{1,40})\2\]|document\.forms\.([A-Za-z_$][\w$]{0,39})|document\.getElementById\((["'])([\w-]{1,40})\5\))\.submit\(\)\s*;?$/

const attr = (token, name) => token.attrs.find(([candidate]) => candidate === name)?.[1]
const has = (token, name) => token.attrs.some(([candidate]) => candidate === name)
const value = (token, name) => { const raw = attr(token, name); return raw === undefined ? undefined : decodeReferences(raw) }
const lower = (token, name) => value(token, name)?.trim().toLowerCase()

/** The form's method: "post", "dialog" and anything else as a browser reads it ("get" for an invalid value). */
const methodOf = (text) => (text === 'post' ? 'POST' : text === 'dialog' ? 'DIALOG' : 'GET')
const encodingOf = (text) => (text === 'multipart/form-data' || text === 'text/plain' ? text : 'application/x-www-form-urlencoded')

/** Parses the page: forms with their controls, the document base and the submit calls its scripts make. */
function parse(html) {
  const forms = []
  const controls = []
  const calls = []
  let base = null
  let current = null // the "form element pointer": a form start tag inside an open form is ignored
  let template = 0
  let select = null // the <select> being read, and the <option> whose label is being collected
  let option = null
  tokenize(html).forEach((token, index) => {
    if (token.kind === 'text' && option) option.label += token.text ?? ''
    if (token.kind === 'end' && !token.foreign) {
      if (token.name === 'template') template = Math.max(0, template - 1)
      else if (token.name === 'form') current = null
      else if (token.name === 'select') select = option = null
      else if (token.name === 'option') option = null
    }
    if (token.kind !== 'start' || token.foreign) return
    if (token.name === 'template') { template += 1; return }
    if (template > 0) return // the contents of a template are inert
    if (token.name === 'base' && base === null && has(token, 'href')) base = value(token, 'href')
    else if (token.name === 'form') {
      if (current || forms.length >= MAX_FORMS) return
      current = { token, id: attr(token, 'id'), name: attr(token, 'name'), controls: [], at: index }
      forms.push(current)
    } else if (token.name === 'script' && token.closed) {
      const type = lower(token, 'type')
      if (type && !/^(?:text\/javascript|application\/javascript|module)$/.test(type)) return
      const call = SUBMIT_CALL.exec((token.text ?? '').trim())
      if (call) calls.push({ index, by: call[1] !== undefined ? ['index', Number(call[1])] : call[3] !== undefined ? ['name', call[3]] : call[4] !== undefined ? ['name', call[4]] : ['id', call[6]] })
    } else if (token.name === 'option' && select) {
      option = { token, label: '' }
      select.options.push(option)
    } else if (CONTROLS.has(token.name)) {
      const control = { token, tag: token.name, index, form: current, formId: has(token, 'form') ? value(token, 'form') : undefined, options: [] }
      if (token.name === 'select') select = control
      controls.push(control)
    }
  })
  // The form attribute overrides the surrounding form; an id that names no form leaves the control without one.
  for (const control of controls.slice(0, MAX_CONTROLS * MAX_FORMS)) {
    const owner = control.formId === undefined ? control.form : forms.find((form) => form.id && form.id === control.formId)
    owner?.controls.push(control)
  }
  return { forms, base, calls }
}

/** The entries a form sends: successful controls in tree order, as of `limit` (a script runs while the page is still parsing). */
function entries(form, submitter, limit = Infinity) {
  const out = []
  for (const control of form.controls.filter((candidate) => candidate.index < limit).slice(0, MAX_CONTROLS)) {
    const { token, tag } = control
    const name = value(token, 'name')
    if (has(token, 'disabled') || !name) continue
    const type = tag === 'input' ? lower(token, 'type') ?? 'text' : tag
    if (control === submitter) {
      if (type === 'image') out.push([`${name}.x`, '0'], [`${name}.y`, '0'])
      else out.push([name, value(token, 'value') ?? ''])
    } else if (tag === 'input' && !NOT_SENT.has(type)) {
      if ((type === 'checkbox' || type === 'radio') && !has(token, 'checked')) continue
      out.push([name, value(token, 'value') ?? (type === 'checkbox' || type === 'radio' ? 'on' : '')])
    } else if (tag === 'textarea') {
      out.push([name, (token.text ?? '').replace(/^\r?\n/, '')])
    } else if (tag === 'select') {
      const usable = control.options.filter((option) => !has(option.token, 'disabled'))
      const chosen = usable.filter((option) => has(option.token, 'selected'))
      const picked = has(token, 'multiple') ? chosen : (chosen.length ? chosen.slice(-1) : usable.slice(0, 1))
      for (const option of picked) out.push([name, value(option.token, 'value') ?? decodeReferences(option.label).trim().replace(/\s+/g, ' ')])
    }
  }
  return out
}

/** Whether the browser's own validation stops a click: a required text control without a value, or an unchecked required checkbox. */
function blocked(form, submitter) {
  if (has(form.token, 'novalidate') || has(submitter.token, 'formnovalidate')) return false
  return form.controls.some(({ token, tag }) => {
    if (!has(token, 'required') || has(token, 'disabled')) return false
    const type = tag === 'input' ? lower(token, 'type') ?? 'text' : tag
    if (type === 'checkbox') return !has(token, 'checked')
    if (tag === 'textarea') return !(token.text ?? '').length
    return tag === 'input' && !NOT_SENT.has(type) && type !== 'radio' && type !== 'hidden' && !(value(token, 'value') ?? '').length
  })
}

/**
 * The requests the administrator's browser sends from this page: { method, url, type, body, origin } with a resolved absolute URL.
 * Each submit button is one click on a freshly opened page; a script that submits a form is one more. At most MAX_REQUESTS.
 */
export function submissions(html, pageUrl = PAGE_URL) {
  const { forms, base, calls } = parse(String(html))
  let baseUrl
  try { baseUrl = base === null ? new URL(pageUrl) : new URL(base.trim(), pageUrl) } catch { baseUrl = new URL(pageUrl) }
  const origin = new URL(pageUrl).origin
  const requests = []
  const send = (form, submitter, limit) => {
    const method = methodOf(submitter && has(submitter.token, 'formmethod') ? lower(submitter.token, 'formmethod') : lower(form.token, 'method'))
    if (method === 'DIALOG') return
    const type = encodingOf(submitter && has(submitter.token, 'formenctype') ? lower(submitter.token, 'formenctype') : lower(form.token, 'enctype'))
    const raw = submitter && has(submitter.token, 'formaction') ? value(submitter.token, 'formaction') : value(form.token, 'action')
    let url
    try { url = raw === undefined || raw.trim() === '' ? new URL(pageUrl) : new URL(raw.trim(), baseUrl) } catch { return }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return
    const body = new URLSearchParams(entries(form, submitter, limit))
    if (method === 'GET') { url.search = body.toString(); url.hash = '' }
    requests.push({ method, url: url.href, type, body: method === 'POST' ? body.toString() : '', origin })
  }
  forms.forEach((form, number) => {
    for (const control of form.controls) {
      const type = lower(control.token, 'type')
      const submits = (control.tag === 'button' && type !== 'button' && type !== 'reset') || (control.tag === 'input' && (type === 'submit' || type === 'image'))
      if (!submits || has(control.token, 'disabled') || blocked(form, control)) continue
      send(form, control, Infinity)
    }
    for (const call of calls) {
      const [kind, key] = call.by
      const hit = kind === 'index' ? number === key : kind === 'id' ? form.id === key : (form.name === key || form.id === key)
      if (hit && form.at < call.index) send(form, null, call.index)
    }
  })
  return requests.slice(0, MAX_REQUESTS)
}
