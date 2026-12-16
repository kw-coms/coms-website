// Public checks of the web-search-output judge: what must NOT count, and how the tokenizer reads markup.
// The inputs that DO award the flag are kept out of the public repository (secrets/answers/ctf-lab-solvers/,
// run by scripts/check-ctf-lab-solvers.mjs).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decodeReferences, executingContexts, tokenize } from '../ctf-labs/web-search-output/judge.mjs'

const none = (html) => assert.deepEqual(executingContexts(html), [], html)

test('escaped text and plain words never count', () => {
  none('<p>&lt;script&gt;x()&lt;/script&gt; and onerror=x() and javascript:x()</p>')
  none('<p>1 < 2 and a<b</p>')
  none('<input value="&quot; onfocus=&quot;x()">')
  none('<a href="https://example.com/?javascript:x()">a</a>')
})

test('a quoted value, a comment and a text-only element hide what they contain', () => {
  none('<input value="<img src=x onerror=x()>">')
  none('<!-- <img src=x onerror=x()> --><p>a</p>')
  none('<textarea><img src=x onerror=x()></textarea>')
  none('<title><img src=x onerror=x()></title>')
  none('<style>a{}</style><p>b</p>')
})

test('inert markup does not run: unclosed or empty or non-JavaScript script, template, wrong attribute pairs, non-event on* names', () => {
  none('<p>a</p><script>x()')
  none('<script>   </script>')
  none('<script src=""></script>')
  none('<script type="application/json">{}</script>')
  none('<script language="vbscript">x()</script>')
  none('<template><img src=x onerror=x()></template>')
  // A template opened inside svg closes inside svg; the HTML template around it stays inert.
  none('<template><svg><template></template></svg><img src=x onerror=x()></template>')
  none('<img src="javascript:x()"><video poster="javascript:x()"></video><base href="javascript:x()">')
  none('<p onion=1 online="">a</p><p one="x">b</p>')
  none('<p onclick="">a</p><p onclick="   ">b</p>')
})

test('a CDATA section in foreign content is text', () => {
  none('<svg><![CDATA[ <img src=x onerror=x()> ]]></svg>')
  // A stray </template> with no HTML template open is ignored: the CDATA after it is still in svg.
  none('<svg></template><![CDATA[ x ><img src=x onerror=x()> ]]></svg>')
})

test('the tokenizer reads text-only elements, quotes and foreign content', () => {
  assert.deepEqual(tokenize('<p a="b>c" d>x</p>').map((token) => token.kind), ['start', 'text', 'end'])
  assert.equal(tokenize('<p a="b>c" d>').find((token) => token.kind === 'start').attrs.length, 2)
  assert.deepEqual(tokenize('<textarea><p></textarea>').map((token) => token.kind), ['start', 'text', 'end'])
  // Inside svg a style element is not text-only; after <svg/> it is again.
  assert.deepEqual(tokenize('<svg><style><b>').map((token) => token.kind), ['start', 'start', 'start'])
  assert.deepEqual(tokenize('<svg/><style><b>').map((token) => token.kind), ['start', 'start', 'text'])
})

test('character references decode once', () => {
  assert.equal(decodeReferences('a&Tab;b&amp;#106;c&#x41;&#66;'), 'a\tb&#106;cAB')
  assert.equal(decodeReferences('&tab;&unknown;&amp'), '&tab;&unknown;&')
})

test('names that exist on Object.prototype are ordinary names', () => {
  for (const name of ['constructor', '__proto__', 'hasOwnProperty', 'toString']) {
    none(`<p><${name} a=1></p>`)
    none(`<p ${name}="1" on${name}="x()">a</p>`)
    assert.equal(decodeReferences(`&${name};`), `&${name};`)
  }
})

test('what a browser does not run is not counted: sandboxed srcdoc, an HTML script with href, a script with a type of data', () => {
  // The srcdoc would run without the sandbox, so these exercise the allow-scripts check itself.
  none('<iframe sandbox srcdoc="&lt;img src=x onerror=x()&gt;"></iframe>')
  none('<iframe sandbox="allow-forms" srcdoc="&lt;img src=x onerror=x()&gt;"></iframe>')
  none('<script href=x></script>')
  none('<script xlink:href=x></script>')
  none('<svg><script src=x></script></svg>')
})
