// A small HTML tokenizer shared by the labs that judge submitted markup (the tokenizer states of the HTML Standard, enough for
// the labs): web-search-output asks where a page runs script, web-csrf asks which forms an administrator would submit.
// Text that an escaped page shows as "<form>" is character data to it, so it never counts as markup.

const RAW_TEXT = new Set(['script', 'style', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript'])
const RCDATA = new Set(['textarea', 'title'])
// Start tags that end foreign (svg/math) content in the HTML parser; this judge returns to HTML content on any of them.
const BREAKOUT = new Set(['b', 'big', 'blockquote', 'body', 'br', 'center', 'code', 'dd', 'div', 'dl', 'dt', 'em', 'embed', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'head', 'hr', 'i', 'img', 'li', 'listing', 'menu', 'meta', 'nobr', 'ol', 'p', 'pre', 'ruby', 's', 'small', 'span', 'strong', 'strike', 'sub', 'sup', 'table', 'tt', 'u', 'ul', 'var'])
export const SPACE = /[\t\n\f\r ]/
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

/** Tokens: { kind: 'start', name, attrs: [[name, value]] } | { kind: 'end', name } | { kind: 'text', text } | { kind: 'comment' }. */
export function tokenize(html) {
  const tokens = []
  let i = 0
  let foreign = 0 // depth inside <svg>/<math>, where style, title and the like are not text-only elements
  let foreignTemplates = 0 // <template> elements opened inside svg/math (ordinary foreign elements there)
  let htmlTemplates = 0 // HTML <template> elements open
  const n = html.length
  while (i < n) {
    const lt = html.indexOf('<', i)
    if (lt < 0) { tokens.push({ kind: 'text', text: html.slice(i) }); break }
    if (lt > i) tokens.push({ kind: 'text', text: html.slice(i, lt) })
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
      tokens.push({ kind: 'text', text: '<' })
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
  const seen = new Set()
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
    if (!seen.has(attrName)) { seen.add(attrName); attrs.push([attrName, value]) }
  }
  return { name, attrs, next: i, selfClosing: html[i - 2] === '/' }
}
