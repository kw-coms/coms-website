import assert from 'node:assert/strict'
import { test } from 'node:test'
import { executingContexts } from '../ctf-labs/web-search-output/judge.mjs'

const kinds = (html) => executingContexts(html).map(({ kind }) => kind)

test('markup that runs script is found by what the tokenizer sees, not by substrings', () => {
  assert.deepEqual(kinds('<p>hi</p><script>x()</script>'), ['script'])
  assert.deepEqual(kinds('<SCRIPT src=a.js></SCRIPT>'), ['script'])
  assert.deepEqual(kinds('<img src=x onerror=x()>'), ['handler'])
  assert.deepEqual(kinds('<input value="a" autofocus onfocus="x()">'), ['handler'])
  assert.deepEqual(kinds('<a href="  java\tscript:x()">a</a>'), ['js-url'])
  assert.deepEqual(kinds('<a href=JavaScript:x()>a</a>'), ['js-url'])
})

test('text that merely contains the words does not count', () => {
  assert.deepEqual(kinds('<p>&lt;script&gt;x()&lt;/script&gt; and onerror=x() and javascript:x()</p>'), [])
  assert.deepEqual(kinds('<p>1 < 2 and a<b</p>'), [])
  assert.deepEqual(kinds('<input value="&quot; onfocus=&quot;x()">'), [])
  assert.deepEqual(kinds('<input value="a &quot;onfocus=x()"> <a href="https://example.com/?javascript:x()">'), [])
})

test('a quoted attribute value, a comment and text-only elements hide what they contain', () => {
  assert.deepEqual(kinds('<input value="<script>x()</script>">'), [])
  assert.deepEqual(kinds('<!-- <script>x()</script> --><p>a</p>'), [])
  assert.deepEqual(kinds('<textarea><script>x()</script></textarea>'), [])
  assert.deepEqual(kinds('<title><img src=x onerror=x()></title>'), [])
  assert.deepEqual(kinds('<style>a{}</style><script type="application/json">{}</script>'), [])
  assert.deepEqual(kinds('<textarea></textarea><script>x()</script>'), ['script'])
})

test('an attribute that is repeated counts once, and a script of a script type runs', () => {
  assert.deepEqual(kinds('<a href="https://example.com" href="javascript:x()">a</a>'), [])
  assert.deepEqual(kinds('<script type="module">x()</script><script type="text/javascript">x()</script>'), ['script', 'script'])
})
