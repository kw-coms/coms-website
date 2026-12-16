// The "관리자에게 링크 보내기" judge: lists where an HTML document would run script, using an HTML tokenizer
// (the tokenizer states of the HTML Standard, enough for this lab) instead of searching for substrings. Text that an
// escaped page shows as "<script>" is character data to the tokenizer, so it never counts. Only contexts a browser
// really executes count: a closed script element with code and a JavaScript type, a real event-handler attribute with a
// value, a javascript: URL in an attribute that navigates or loads it (after character references are decoded), and
// the same inside an iframe's srcdoc. The known gaps are listed in README.md.

const RAW_TEXT = new Set(['script', 'style', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript'])
const RCDATA = new Set(['textarea', 'title'])
// Start tags that end foreign (svg/math) content in the HTML parser; this judge returns to HTML content on any of them.
const BREAKOUT = new Set(['b', 'big', 'blockquote', 'body', 'br', 'center', 'code', 'dd', 'div', 'dl', 'dt', 'em', 'embed', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'head', 'hr', 'i', 'img', 'li', 'listing', 'menu', 'meta', 'nobr', 'ol', 'p', 'pre', 'ruby', 's', 'small', 'span', 'strong', 'strike', 'sub', 'sup', 'table', 'tt', 'u', 'ul', 'var'])
const JS_TYPE = /^(?:(?:text|application)\/(?:x-)?(?:java|ecma|j|live)script(?:1\.[0-5])?|module)$/
const JS_LANGUAGE = /^(?:java|ecma|j|live)script(?:1\.[0-5])?$/
const SPACE = /[\t\n\f\r ]/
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
const NAMED = new Map(Object.entries({ Tab: '\t', NewLine: '\n', colon: ':', amp: '&', AMP: '&', lt: '<', gt: '>', quot: '"', apos: "'", lpar: '(', rpar: ')', sol: '/', nbsp: '\u00a0' }))
const NAMED_WITHOUT_SEMICOLON = new Set(['amp', 'lt', 'gt', 'quot'])

/** Character references in an attribute value, decoded once (so "&amp;#106;" stays "&#106;" as in a browser). */
export function decodeReferences(value) {
  return value.replace(/&(?:#[xX]([0-9a-fA-F]{1,8})|#([0-9]{1,8})|([A-Za-z][A-Za-z0-9]{1,9}))(;?)/g, (whole, hex, dec, name, semicolon) => {
    if (name) return NAMED.has(name) && (semicolon || NAMED_WITHOUT_SEMICOLON.has(name)) ? NAMED.get(name) : whole
    const code = hex ? parseInt(hex, 16) : parseInt(dec, 10)
    return code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff) ? '\ufffd' : String.fromCodePoint(code)
  })
}

/** Tokens: { kind: 'start', name, attrs: [[name, value]] } | { kind: 'end', name } | { kind: 'text' } | { kind: 'comment' }. */
export function tokenize(html) {
  const tokens = []
  let i = 0
  let foreign = 0 // depth inside <svg>/<math>, where style, title and the like are not text-only elements
  let foreignTemplates = 0 // <template> elements opened inside svg/math (ordinary foreign elements there)
  let htmlTemplates = 0 // HTML <template> elements open
  const n = html.length
  while (i < n) {
    const lt = html.indexOf('<', i)
    if (lt < 0) { tokens.push({ kind: 'text' }); break }
    if (lt > i) tokens.push({ kind: 'text' })
    i = lt
    const next = html[i + 1]
    if (next === '!' && foreign > 0 && html.startsWith('<![CDATA[', i)) {
      // Foreign content: a CDATA section is character data.
      const close = html.indexOf(']]>', i + 9)
      tokens.push({ kind: 'text' })
      i = close < 0 ? n : close + 3
    } else if (next === '!' && html.startsWith('<!--', i)) {
      // "<!-->" and "<!--->" are empty comments; otherwise a comment ends at the first "-->" (or "--!>").
      let end = i + 4
      if (html[end] === '>') end += 1
      else if (html.startsWith('->', end)) end += 2
      else {
        const close = /--!?>/g
        close.lastIndex = end
        const found = close.exec(html)
        end = found ? found.index + found[0].length : n
      }
      tokens.push({ kind: 'comment' })
      i = end
    } else if (next === '!' || next === '?' || (next === '/' && !/[A-Za-z]/.test(html[i + 2] ?? ''))) {
      // Bogus comment (<!DOCTYPE, <?, "</ ") ends at the first ">".
      const gt = html.indexOf('>', i)
      tokens.push({ kind: 'comment' })
      i = gt < 0 ? n : gt + 1
    } else if (/[A-Za-z]/.test(next ?? '') || next === '/') {
      const end = next === '/'
      const tag = readTag(html, i + (end ? 2 : 1))
      i = tag.next
      if (end) {
        if ((tag.name === 'svg' || tag.name === 'math') && foreign > 0) foreign -= 1
        let foreignEnd = foreign > 0
        if (tag.name === 'template') {
          // In svg/math, </template> closes a template opened there. Failing that it leaves foreign content only to close
          // an open HTML <template> (<template><svg></template>); with neither open the parser ignores it and stays in svg.
          if (foreign > 0 && foreignTemplates > 0) foreignTemplates -= 1
          else if (htmlTemplates > 0) { foreign = 0; htmlTemplates -= 1; foreignEnd = false }
          else if (foreign > 0) continue
        }
        if (foreign === 0) foreignTemplates = 0
        tokens.push({ kind: 'end', name: tag.name, foreign: foreignEnd })
        continue
      }
      if (foreign > 0 && BREAKOUT.has(tag.name)) { foreign = 0; foreignTemplates = 0 }
      if (foreign > 0 && tag.name === 'template' && !tag.selfClosing) foreignTemplates += 1
      if (foreign === 0 && tag.name === 'template') htmlTemplates += 1
      const token = { kind: 'start', name: tag.name, attrs: tag.attrs, foreign: foreign > 0 }
      tokens.push(token)
      if (tag.name === 'svg' || tag.name === 'math') { if (!tag.selfClosing) foreign += 1; continue }
      if (tag.name === 'plaintext' && foreign === 0) { tokens.push({ kind: 'text' }); break }
      // In foreign content only script keeps text-only handling here (its code is plain text in practice).
      if (foreign === 0 ? RAW_TEXT.has(tag.name) || RCDATA.has(tag.name) : tag.name === 'script') {
        // Everything up to the matching end tag is text, whatever tags it seems to contain.
        const close = new RegExp(`</${tag.name}(?=[\\t\\n\\f\\r />])`, 'ig')
        close.lastIndex = i
        const found = close.exec(html)
        token.closed = Boolean(found)
        token.text = html.slice(i, found ? found.index : n)
        if (token.text) tokens.push({ kind: 'text' })
        i = found ? found.index : n
      }
    } else {
      tokens.push({ kind: 'text' })
      i += 1
    }
  }
  return tokens
}

/** Reads a tag name and its attributes from `from`; `next` is the index after the closing ">". */
function readTag(html, from) {
  const n = html.length
  let i = from
  while (i < n && !SPACE.test(html[i]) && html[i] !== '/' && html[i] !== '>') i += 1
  const name = html.slice(from, i).toLowerCase()
  const attrs = []
  while (i < n) {
    while (i < n && (SPACE.test(html[i]) || html[i] === '/')) i += 1
    if (i >= n) break
    if (html[i] === '>') { i += 1; break }
    const startName = i
    i += 1 // the first character is part of the name even when it is "="
    while (i < n && !SPACE.test(html[i]) && html[i] !== '/' && html[i] !== '>' && html[i] !== '=') i += 1
    const attrName = html.slice(startName, i).toLowerCase()
    while (i < n && SPACE.test(html[i])) i += 1
    let value = ''
    if (html[i] === '=') {
      i += 1
      while (i < n && SPACE.test(html[i])) i += 1
      const quote = html[i]
      if (quote === '"' || quote === "'") {
        const close = html.indexOf(quote, i + 1)
        value = html.slice(i + 1, close < 0 ? n : close)
        i = close < 0 ? n : close + 1
      } else {
        const startValue = i
        while (i < n && !SPACE.test(html[i]) && html[i] !== '>') i += 1
        value = html.slice(startValue, i)
      }
    }
    // The first attribute with a name wins, as in a browser.
    if (!attrs.some(([existing]) => existing === attrName)) attrs.push([attrName, value])
  }
  return { name, attrs, next: i, selfClosing: html[i - 2] === '/' }
}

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
