// The "관리자에게 링크 보내기" judge: lists where an HTML document would run script, using an HTML tokenizer
// (the tokenizer states of the HTML Standard, enough for this lab) instead of searching for substrings. Text that an
// escaped page shows as "<script>" is character data to the tokenizer, so it never counts.
// Ceiling: foreign content (svg/math) is tokenized like HTML, and script text rules like "<!--" inside a script are
// not modelled. Neither makes a document execute that the browser would not, in this lab's page.

const RAW_TEXT = new Set(['script', 'style', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript'])
const RCDATA = new Set(['textarea', 'title'])
const URL_ATTRS = new Set(['href', 'src', 'action', 'formaction', 'data', 'xlink:href', 'poster'])
const SCRIPT_TYPE = /^(?:(?:text|application)\/(?:x-)?(?:java|ecma|j|live)script(?:1\.[0-5])?|module)$/
const SPACE = /[\t\n\f\r ]/

/** Tokens: { kind: 'start', name, attrs: [[name, value]] } | { kind: 'end', name } | { kind: 'text' } | { kind: 'comment' }. */
export function tokenize(html) {
  const tokens = []
  let i = 0
  const n = html.length
  while (i < n) {
    const lt = html.indexOf('<', i)
    if (lt < 0) { tokens.push({ kind: 'text' }); break }
    if (lt > i) tokens.push({ kind: 'text' })
    i = lt
    const next = html[i + 1]
    if (next === '!' && html.startsWith('<!--', i)) {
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
      if (end) { tokens.push({ kind: 'end', name: tag.name }); continue }
      tokens.push({ kind: 'start', name: tag.name, attrs: tag.attrs })
      if (tag.name === 'plaintext') { tokens.push({ kind: 'text' }); break }
      if (RAW_TEXT.has(tag.name) || RCDATA.has(tag.name)) {
        // Everything up to the matching end tag is text, whatever tags it seems to contain.
        const close = new RegExp(`</${tag.name}(?=[\\t\\n\\f\\r />])`, 'ig')
        close.lastIndex = i
        const found = close.exec(html)
        if (found) { if (found.index > i) tokens.push({ kind: 'text' }); i = found.index } else { tokens.push({ kind: 'text' }); i = n }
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
  return { name, attrs, next: i }
}

/** What a URL attribute's value is to a browser: leading control/space and any tab or newline dropped, then the scheme. */
const isScriptUrl = (value) => /^javascript:/i.test(value.replace(/[\t\n\r]/g, '').replace(/^[\u0000- ]+/, ''))

/** Where the document runs script: script elements, event-handler attributes and javascript: URLs. */
export function executingContexts(html) {
  const found = []
  for (const token of tokenize(html)) {
    if (token.kind !== 'start') continue
    if (token.name === 'script') {
      const type = token.attrs.find(([name]) => name === 'type')?.[1].trim().toLowerCase()
      if (!type || SCRIPT_TYPE.test(type)) found.push({ kind: 'script', tag: 'script' })
    }
    for (const [name, value] of token.attrs) {
      if (/^on/.test(name)) found.push({ kind: 'handler', tag: token.name, attr: name })
      else if (URL_ATTRS.has(name) && isScriptUrl(value)) found.push({ kind: 'js-url', tag: token.name, attr: name })
    }
  }
  return found
}
