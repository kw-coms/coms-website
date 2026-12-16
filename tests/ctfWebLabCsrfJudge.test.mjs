// Public checks of the web-csrf judge: what must NOT be sent (the judge decides only a strict subset, so every refusal class is
// here), and how a form in the subset becomes a request. They use an unrelated site (https://other.example), so none of them is
// a page that changes the lab's state. The pages that do change it are kept out of the public repository
// (secrets/answers/ctf-lab-solvers/, run by scripts/check-ctf-lab-solvers.mjs).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MAX_CONTROLS, MAX_REQUESTS, judge, submissions } from '../ctf-labs/web-csrf/judge.mjs'

const X = 'https://other.example/x'
const form = (inner, attrs = `method=post action="${X}"`) => `<form ${attrs}>${inner}</form>`
const none = (html) => assert.deepEqual(submissions(html), [], html)
const one = (html) => { const found = submissions(html); assert.equal(found.length, 1, html); return found[0] }

test('text that only looks like a form is not a form', () => {
  none('<p>&lt;form method=post action=https://other.example/x&gt;&lt;button&gt;go&lt;/button&gt;&lt;/form&gt;</p>')
  none('<!-- <form method=post action=https://other.example/x><button>go</button></form> -->')
  none('<textarea><form action=https://other.example/x><button>go</button></form></textarea>')
  none('<noscript><form action=https://other.example/x><button>go</button></form></noscript>')
})

test('a page with a refused tag is not judged, and says why', () => {
  for (const tag of ['svg', 'math', 'template', 'base', 'iframe', 'frame', 'frameset', 'object', 'embed', 'table']) {
    const html = `<${tag}></${tag}>${form('<input name=a value=1><button>go</button>')}`
    none(html)
    assert.match(judge(html).notes[0], new RegExp(`<${tag}>`), tag)
  }
  none('<svg><form method=post action="https://other.example/x"></form></svg><form method=post action="https://other.example/x"><input name=a value=1><button>go</button></form>')
  none('<base href="https://other.example/d/"><form method=post action=x><button>go</button></form>')
  none('<form method=post action=x><input name=a value=1></form><script>document.forms[0].submit()</script><base href="https://other.example/d/">')
})

test('a form outside the subset is not judged, and says why', () => {
  const outside = [
    form('<button>go</button>', 'method=" post" action="https://other.example/x"'), form('<button>go</button>', 'method=dialog action="https://other.example/x"'),
    form('<button>go</button>', 'method=put action="https://other.example/x"'), form('<button>go</button>', `method=post enctype="multipart/form-data" action="${X}"`),
    form('<button>go</button>', `method=post enctype=text/plain action="${X}"`), form('<button>go</button>', 'method=post action="&nbsp;https://other.example/x"'),
    form('<button>go</button>', `method=post action=" ${X}"`), form('<button>go</button>', `method=post action="${X}" target=_blank`),
    form('<button>go</button>', `method=post action="${X}" onsubmit="return false"`), form('<button>go</button>', `method=post action="${X}" accept-charset=utf-16`),
    form('<input name=a value=1><input type=" submit">'), form('<input name=a value=1><input type=SUBMIT>'), form('<input type=number name=a value=abc><button>go</button>'),
    form('<input type=checkbox name=a value=1 checked><button>go</button>'), form('<input type=radio name=r value=a checked><input type=radio name=r value=b checked><button>go</button>'),
    form('<input type=file name=a><button>go</button>'), form('<input type=image name=a>'), form('<input type=reset><button>go</button>'),
    form('<select name=s><option>v</option></select><button>go</button>'), form('<select name=s size=2><option>v</option></select><button>go</button>'),
    form('<select name=s><option>v</option><option disabled selected>w</option></select><button>go</button>'), form('<select name=s><option>&nbsp;v</option></select><button>go</button>'),
    form('<textarea name=t>x</textarea><button>go</button>'), form('<fieldset disabled><input name=a value=1></fieldset><button>go</button>'),
    form('<input name=a value=1 disabled><button>go</button>'), form('<input name=a required><button>go</button>'), form('<input name=a pattern="[0-9]+" value=1><button>go</button>'),
    form('<input name=a value=1 form=other><button>go</button>'), form('<input name=a value=1><button disabled>go</button>'), form('<input name=a value=1><button type=button>go</button>'),
    form('<input name=a value=1><button type=reset>go</button>'), form('<input name=a value=1><button formaction="https://other.example/y">go</button>'),
    form('<input name=a value=1><button formmethod=get>go</button>'), form('<input name=a value=1><button formenctype=text/plain>go</button>'),
    form('<input name=a value=1><button commandfor=d command=show-modal>go</button>'), form('<input name=a value=1><button onclick="return false">go</button>'),
    form('<input type=hidden name=submit value=1><button>go</button>'), form('<input name=a value=1><button id=submit>go</button>'), form('<input name=a value=1><button name=submit>go</button>'),
    form('<input type=hidden name=_charset_ value=x><button>go</button>'), form('<input name=a value="a&#10;b"><button>go</button>'),
    form('<input type=submit name=go><input name=a value=1>'), form('<form action="https://other.example/y"><input name=a value=1><button>go</button></form>'),
  ]
  for (const html of outside) { none(html); assert.equal(judge(html).notes.length > 0, true, html) }
  // A control elsewhere that points at the form with form= also takes it out of the subset.
  none(`${form('<input name=a value=1><button>go</button>', `id=f method=post action="${X}"`)}<input form=f name=b value=2>`)
  none(`${form('<input name=a value=1><button>go</button>', `id="x&amp;" method=post action="${X}"`)}<input form="x&amp;" name=b>`)
})

test('a form with no way to be submitted sends nothing', () => {
  none(form('<input name=a value=1>'))
  none(form('<input name=a value=1>', 'method=post'))
  none('<form action="javascript:void(0)"><button>go</button></form>')
  none('<form method=post action="https://other.example/x"><input name=a value=1>')
})

test('a form in the subset is read the way a browser reads it', () => {
  assert.deepEqual(one(form('<input name=a value=1><input type=hidden name=b value="é &amp; x"><button name=go value=y>go</button>')),
    { method: 'POST', url: X, type: 'application/x-www-form-urlencoded', body: 'a=1&b=%C3%A9+%26+x&go=y', origin: 'https://club-fun.example' })
  assert.equal(one(form('<button>go</button>', 'METHOD=POST action=/x')).url, 'https://club-fun.example/x')
  assert.equal(one(form('<input name=a value=1><input type=submit value=go>', 'action="https://other.example/x?old=1"')).url, 'https://other.example/x?a=1')
  assert.equal(one(form('<button>go</button>', 'method=GeT action=x')).method, 'GET')
  assert.equal(one(form('<button>go</button>', `method=post enctype=application/x-www-form-urlencoded action="${X}"`)).method, 'POST')
  // Each submit button is its own click, and only the clicked button's name is sent.
  assert.deepEqual(submissions(form('<button name=a>one</button><button name=b>two</button><input name=c value=3>')).map((request) => request.body), ['a=&c=3', 'b=&c=3'])
})

test('a script submits only when it is the one script and its whole text is exactly document.forms[0].submit()', () => {
  const f = form('<input name=a value=1>')
  assert.equal(one(`${f}<script>document.forms[0].submit();</script>`).body, 'a=1')
  assert.equal(one(`${f}<script type="text/javascript">\n document.forms[0].submit()\n</script>`).body, 'a=1')
  assert.equal(one(form('<input name=a value=1><script>document.forms[0].submit()</script><input name=b value=2>')).body, 'a=1')
  for (const script of ['<script src="https://other.example/s.js">document.forms[0].submit()</script>', '<script nomodule>document.forms[0].submit()</script>',
    '<script language=vbscript>document.forms[0].submit()</script>', '<script for=window event=onunload>document.forms[0].submit()</script>', '<script type="module">document.forms[0].submit()</script>',
    '<script type="text/plain">document.forms[0].submit()</script>', '<script>document.forms[1].submit()</script>', '<script>document.forms["0"].submit()</script>',
    '<script>document.forms[\'n\'].submit()</script>', '<script>document.getElementById("f").submit()</script>', '<script>/* x */ document.forms[0].submit()</script>',
    '<script>alert(1); document.forms[0].submit()</script>', '<script>document.forms[0].submit()', '<script>document.forms[0].submit(1)</script>',
    '<script>document.forms[0].addEventListener("submit", (e) => e.preventDefault())</script>', '<script>document.forms[0].a.value = "2"</script>',
    '<script>document.forms[0].submit()</script><script>document.forms[0].submit()</script>', '<script></script>']) {
    // A clickable form: ignoring the script would still send the click, so only refusing the whole page gives no request.
    const html = `${form('<input name=a value=1><button>go</button>')}${script}`
    none(html)
    assert.equal(judge(html).notes.length, 1, html)
  }
  none(`<script>document.forms[0].submit()</script>${f}`)
})

test('the page is refused for on* attributes, form=, id/name on anything but the form controls, a second form, and too many fields', () => {
  const inner = '<input name=a value=1><button>go</button>'
  for (const html of [
    form('<input name=a value=1><button onclick="this.form.a.value=2">go</button>'), `<body onload="document.forms[0].action='https://other.example/y'">${form(inner)}</body>`,
    form('<img src=x onerror="document.forms[0].a.value=2"><input name=a value=1><button>go</button>'), form(inner, `method=post action="${X}" onsubmit="return false"`),
    form(inner, `name=forms method=post action="${X}"`), form(inner, `id=f method=post action="${X}"`), form(`<img name=forms>${inner}`), form(`<img name=getElementById>${inner}`),
    form(`<a name=item></a>${inner}`), `<html id=forms><body>${form(inner)}</body></html>`, `<body id=f>${form(inner)}</body>`, `<p id=constructor></p>${form(inner)}`, `<meta name=viewport>${form(inner)}`,
    form(inner) + form(inner), form(inner) + '<form method=post action="https://other.example/y"><input name=b><button>go</button></form>', '<p>no form</p>',
    form('<form method=post action="https://other.example/y"><input name=b><button>go</button></form>'),
    `${form(inner)}<select name=s form=f><option>v</option></select>`, `${form(inner, `id=f method=post action="${X}"`)}<textarea name=t form=f>x</textarea>`, `${form(inner)}<input name=b form=f>`,
    form('<input name=a value=1 form=f><button>go</button>'), `${form(inner)}<input name=c value=1>`, `${form(inner)}<button name=c>x</button>`,
    form(`${Array.from({ length: 850 }, (_, n) => `<input name=a${n} value=1>`).join('')}<button>go</button>`),
  ]) { none(html); assert.equal(judge(html).notes.length, 1, html) }
  // 200 named fields are still judged, 201 are refused rather than cut short.
  const named = (count) => form(`${Array.from({ length: count }, (_, n) => `<input name=a${n} value=1>`).join('')}<button>go</button>`)
  assert.equal(new URLSearchParams(one(named(MAX_CONTROLS)).body).size, MAX_CONTROLS)
  none(named(MAX_CONTROLS + 1))
})

test('the work is bounded', () => {
  assert.equal(MAX_CONTROLS, 200)
  assert.equal(MAX_REQUESTS, 8)
  assert.equal(submissions(form(`${'<button>go</button>'.repeat(20)}`)).length, 8)
  assert.deepEqual(submissions('<'.repeat(20000)), [])
  assert.deepEqual(submissions(form('<button>go</button>').repeat(500)), [])
})
