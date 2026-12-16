// The "관리자에게 링크 보내기" judge: lists where an HTML document would run script, using an HTML tokenizer
// (the tokenizer states of the HTML Standard, enough for this lab) instead of searching for substrings. Text that an
// escaped page shows as "<script>" is character data to the tokenizer, so it never counts. Only contexts a browser
// really executes count: a closed script element with code and a JavaScript type, a real event-handler attribute with a
// value, a javascript: URL in an attribute that navigates or loads it (after character references are decoded), and
// the same inside an iframe's srcdoc. The known gaps are listed in README.md.

import { decodeReferences, tokenize } from '../_common/html.mjs'

export { decodeReferences, tokenize }

const JS_TYPE = /^(?:(?:text|application)\/(?:x-)?(?:java|ecma|j|live)script(?:1\.[0-5])?|module)$/
const JS_LANGUAGE = /^(?:java|ecma|j|live)script(?:1\.[0-5])?$/
const EVENTS = new Set(`abort afterprint animationend animationiteration animationstart auxclick beforeinput beforematch beforeprint beforetoggle beforeunload
  begin blur cancel canplay canplaythrough change click close command contextlost contextmenu contextrestored copy cuechange cut dblclick drag dragend dragenter
  dragleave dragover dragstart drop durationchange emptied end ended error focus focusin focusout formdata fullscreenchange gotpointercapture hashchange input
  invalid keydown keypress keyup languagechange load loadeddata loadedmetadata loadstart lostpointercapture message messageerror mousedown mouseenter mouseleave
  mousemove mouseout mouseover mouseup mousewheel offline online pagehide pagereveal pageshow pageswap paste pause play playing pointercancel pointerdown
  pointerenter pointerleave pointermove pointerout pointerover pointerrawupdate pointerup popstate progress ratechange readystatechange rejectionhandled repeat
  reset resize scroll scrollend search securitypolicyviolation seeked seeking select selectionchange selectstart slotchange stalled storage submit suspend
  timeupdate toggle touchcancel touchend touchmove touchstart transitioncancel transitionend transitionrun transitionstart unhandledrejection unload
  volumechange waiting webkitanimationend webkitanimationiteration webkitanimationstart webkittransitionend wheel`.split(/\s+/))
// Attributes a browser follows or loads as a URL, by element: only these can run a javascript: URL.
const URL_PAIRS = new Map(Object.entries({ a: ['href', 'xlink:href'], area: ['href'], iframe: ['src'], frame: ['src'], embed: ['src'], object: ['data'], form: ['action'], button: ['formaction'], input: ['formaction'] }))

/** What a URL attribute's value is to a browser: leading control/space and any tab or newline dropped, then the scheme. */
const isScriptUrl = (value) => /^javascript:/i.test(value.replace(/[\t\n\r]/g, '').replace(/^[\u0000-\u0020]+/, ''))

const attr = (token, name) => token.attrs.find(([candidate]) => candidate === name)?.[1]

/** A script element runs when it is closed, has code or a source, and its type (or language) is JavaScript. */
function runs(token) {
  if (!token.closed) return false
  const type = attr(token, 'type')?.trim().toLowerCase()
  const language = attr(token, 'language')?.trim().toLowerCase()
  if (type ? !JS_TYPE.test(type) : language && !JS_LANGUAGE.test(language)) return false
  // An HTML script loads its src; an svg script loads href or xlink:href.
  const source = token.foreign ? attr(token, 'href') || attr(token, 'xlink:href') : attr(token, 'src')
  return /\S/.test(token.text ?? '') || Boolean(source?.trim())
}

/** A sandboxed iframe runs no script in its srcdoc unless the sandbox list has allow-scripts. */
const scriptsAllowed = (token) => {
  const sandbox = attr(token, 'sandbox')
  return sandbox === undefined || decodeReferences(sandbox).toLowerCase().split(/\s+/).includes('allow-scripts')
}

/** Where the document runs script: script elements, event-handler attributes and javascript: URLs, also inside a srcdoc. */
export function executingContexts(html, depth = 0) {
  const found = []
  let template = 0
  for (const token of tokenize(html)) {
    if (token.kind === 'end' && token.name === 'template' && !token.foreign) template = Math.max(0, template - 1)
    if (token.kind !== 'start') continue
    if (token.name === 'template' && !token.foreign) { template += 1; continue } // in svg/math it is an ordinary element
    if (template > 0) continue // the contents of a template are inert
    if (token.name === 'script' && runs(token)) found.push({ kind: 'script', tag: 'script' })
    for (const [name, raw] of token.attrs) {
      const value = decodeReferences(raw)
      if (/^on[a-z]+$/.test(name) && EVENTS.has(name.slice(2)) && /\S/.test(value)) found.push({ kind: 'handler', tag: token.name, attr: name })
      else if (URL_PAIRS.get(token.name)?.includes(name) && isScriptUrl(value)) found.push({ kind: 'js-url', tag: token.name, attr: name })
      else if (token.name === 'iframe' && name === 'srcdoc' && depth < 2 && scriptsAllowed(token) && executingContexts(value, depth + 1).length) found.push({ kind: 'srcdoc', tag: 'iframe', attr: name })
    }
  }
  return found
}
