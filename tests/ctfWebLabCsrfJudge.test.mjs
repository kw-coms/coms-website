// Public checks of the web-csrf judge: what must NOT be sent, and how a form becomes a request. They use an unrelated site
// (https://other.example), so none of them is a page that changes the lab's state. The pages that do change it are kept out of the
// public repository (secrets/answers/ctf-lab-solvers/, run by scripts/check-ctf-lab-solvers.mjs).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { submissions } from '../ctf-labs/web-csrf/judge.mjs'

const none = (html) => assert.deepEqual(submissions(html), [], html)
const one = (html) => { const found = submissions(html); assert.equal(found.length, 1, html); return found[0] }

test('text that only looks like a form is not a form', () => {
  none('<p>&lt;form method=post action=https://other.example/x&gt;&lt;button&gt;go&lt;/button&gt;&lt;/form&gt;</p>')
  none('<!-- <form method=post action=https://other.example/x><button>go</button></form> -->')
  none('<textarea><form action=https://other.example/x><button>go</button></form></textarea>')
  none('<template><form action=https://other.example/x><button>go</button></form></template>')
  none('<svg><form action=https://other.example/x><button>go</button></form></svg>')
  none('<form action="https://other.example/x"><input name=a value=1>')
})

test('a form with no way to be submitted sends nothing', () => {
  none('<form action="https://other.example/x"><input name=a value=1><button type=button>go</button></form>')
  none('<form action="https://other.example/x"><input name=a value=1><button type=reset>go</button></form>')
  none('<form action="https://other.example/x"><input name=a value=1><button disabled>go</button></form>')
  none('<form action="https://other.example/x"><input name=a required><button>go</button></form>')
  none('<form method=dialog action="https://other.example/x"><button>go</button></form>')
  none('<button formaction="https://other.example/x">go</button>')
  none('<script>document.forms[0].submit()</script><form action="https://other.example/x"><input name=a value=1></form>')
  none('<form action="https://other.example/x"><input name=a value=1></form><script>alert(1); document.forms[0].submit()</script>')
  none('<form action="javascript:void(0)"><button>go</button></form>')
})

test('a form is read the way a browser reads it', () => {
  assert.deepEqual(one('<form method=POST action="https://other.example/x"><input name=a value=1><button>go</button></form>'),
    { method: 'POST', url: 'https://other.example/x', type: 'application/x-www-form-urlencoded', body: 'a=1', origin: 'https://club-fun.example' })
  assert.equal(one('<form method=post action=/x><button>go</button></form>').url, 'https://club-fun.example/x')
  assert.equal(one('<base href="https://other.example/dir/"><form method=post action=x><button>go</button></form>').url, 'https://other.example/dir/x')
  assert.equal(one('<form method=get action="https://other.example/x?old=1"><input name=a value=1><button>go</button></form>').url, 'https://other.example/x?a=1')
  assert.equal(one('<form method=post action="https://other.example/x"><button formaction="https://other.example/y">go</button></form>').url, 'https://other.example/y')
  assert.equal(one('<form method=post action="https://other.example/x"><button formmethod=get>go</button></form>').method, 'GET')
  assert.equal(one('<form method=put action="https://other.example/x"><button>go</button></form>').method, 'GET')
  assert.equal(one('<form method=post enctype="multipart/form-data" action="https://other.example/x"><button>go</button></form>').type, 'multipart/form-data')
})

test('only successful controls are sent', () => {
  const body = one('<form method=post action="https://other.example/x"><input name=a value=1><input name=b value=2 disabled><input value=3><input type=checkbox name=c value=4>'
    + '<input type=checkbox name=d value=5 checked><input type=hidden name=e value="&amp;"><textarea name=f>\nhi</textarea><select name=g><option>x<option selected value=y>z</select>'
    + '<button name=h value=6>go</button></form>').body
  assert.equal(body, 'a=1&d=5&e=%26&f=hi&g=y&h=6')
  // Each submit button is its own click, and only the clicked button's name is sent.
  assert.deepEqual(submissions('<form method=post action="https://other.example/x"><button name=a>one</button><button name=b>two</button></form>').map((request) => request.body), ['a=', 'b='])
})

test('a nested form is ignored, form= moves a control, an unknown form= drops it', () => {
  assert.equal(one('<form method=post action="https://other.example/x"><form action="https://other.example/y"><input name=a value=1><button>go</button></form>').url, 'https://other.example/x')
  assert.equal(one('<form id=f method=post action="https://other.example/x"><button>go</button></form><input form=f name=a value=1>').body, 'a=1')
  assert.equal(one('<form method=post action="https://other.example/x"><input form=nope name=a value=1><button>go</button></form>').body, '')
})

test('a script submits the form with the controls parsed so far, and only an exact one-line call counts', () => {
  assert.equal(one('<form id=f method=post action="https://other.example/x"><input name=a value=1></form><script>document.getElementById("f").submit();</script>').body, 'a=1')
  assert.equal(one('<form method=post action="https://other.example/x"><input name=a value=1><script>document.forms[0].submit()</script><input name=b value=2></form>').body, 'a=1')
  none('<form id=f method=post action="https://other.example/x"></form><script type="text/plain">document.getElementById("f").submit()</script>')
  none('<form id=f method=post action="https://other.example/x"></form><script>document.getElementById("g").submit()</script>')
  none('<form id=f method=post action="https://other.example/x"></form><script>/* document.getElementById("f").submit() */</script>')
})

test('the work is bounded', () => {
  assert.ok(submissions('<form method=post action="https://other.example/x"><button>go</button></form>'.repeat(50)).length <= 8)
  assert.ok(submissions(`<form method=post action="https://other.example/x">${'<input name=a value=1>'.repeat(150)}<button>go</button></form>`)[0].body.length < 150 * 4)
  assert.deepEqual(submissions(`<form method=post action="https://other.example/x">${'<input name=a value=1>'.repeat(5000)}<button>go</button></form>`), [])
  assert.deepEqual(submissions('<'.repeat(20000)), [])
})
