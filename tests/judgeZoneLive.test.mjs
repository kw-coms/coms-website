import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { CASE_COUNT, EXPECTED, MUTATIONS, STARTER, caseInput, caseExpected, generateInput, mutate } from '../src/pages/study/exercises/liveJudge/judgeCases.ts'
import { firstDifference, sameOutput, tokens, verdictLabel } from '../src/pages/study/exercises/liveJudge/judgeVerdict.ts'
import { runJudge } from '../src/pages/study/exercises/liveJudge/runJudge.ts'
import { connectSandbox, isOwnReply, SandboxError, SANDBOX_ATTRIBUTE, SANDBOX_URL } from '../src/pages/study/exercises/liveJudge/judgeSandbox.ts'
import { tokenize } from '../src/pages/study/exercises/liveJudge/highlightJs.ts'
import { brightness, buildAlgorithmCells, buildCtfCells, topTopics } from '../src/pages/study/exercises/liveJudge/problemMapData.ts'
import { freshSince, resolveView, VIEW_KEY } from '../src/pages/study/exercises/liveJudge/mapViewRules.ts'
import { numberedExercises } from '../src/pages/study/exercises/problems/index.ts'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

// ---- the ten cases, verified by an independent reference ---------------------------------------------------

// O(N^2) dynamic programming: a different algorithm from the starter's binary search.
function referenceLis(stdin) {
  const a = stdin.split('\n')[1].split(' ').map(Number)
  const d = a.map(() => 1)
  let best = 0
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < i; j++) if (a[j] < a[i] && d[j] + 1 > d[i]) d[i] = d[j] + 1
    best = Math.max(best, d[i])
  }
  return String(best)
}

function execute(code, stdin, timeout = 1000) {
  const lines = stdin.split('\n')
  let p = 0
  const out = []
  const context = vm.createContext({ input: () => lines[p++], console: { log: (...x) => out.push(x.join(' ')) } })
  vm.runInContext(`(function (input, console) {${code}\n})(input, console)`, context, { timeout })
  return out.join('\n')
}

test('there are ten cases and every expected output matches the independent reference', () => {
  assert.equal(CASE_COUNT, 10)
  assert.equal(EXPECTED.length, 10)
  for (let i = 0; i < CASE_COUNT; i++) assert.equal(caseExpected(i), referenceLis(caseInput(i)), `case ${i + 1}`)
})

test('the generated cases have the sizes the judge card promises and are deterministic', () => {
  assert.equal(caseInput(8).split('\n')[0], '1000')
  assert.equal(caseInput(9).split('\n')[0], '50000')
  assert.equal(caseInput(9).split('\n')[1].split(' ').length, 50000)
  assert.equal(generateInput(7919, 50), generateInput(7919, 50))
  assert.notEqual(generateInput(1, 50), generateInput(2, 50))
})

test('the starter solves all ten cases', () => {
  for (let i = 0; i < CASE_COUNT; i++) assert.equal(execute(STARTER, caseInput(i)), caseExpected(i), `case ${i + 1}`)
})

test('each one-edit variant shows its own verdict', () => {
  for (const [key, { from }] of Object.entries(MUTATIONS)) {
    assert.equal(STARTER.split(from).length - 1, 1, `${key}: the text to edit occurs exactly once`)
    assert.notEqual(mutate(key), STARTER)
  }
  // 틀리게: `<=` first goes wrong on case 3 (all equal values), and passes the two before it.
  const wa = mutate('wa')
  const firstWrong = [...Array(CASE_COUNT).keys()].find((i) => execute(wa, caseInput(i)) !== caseExpected(i))
  assert.equal(firstWrong, 2)
  assert.equal(execute(wa, caseInput(2)), '5')
  // 무한 루프: never finishes within the limit.
  assert.throws(() => execute(mutate('tle'), caseInput(0), 200), /timed out/)
  // 런타임 에러: throws a TypeError on the very first case.
  assert.throws(() => execute(mutate('re'), caseInput(0)), { name: 'TypeError' })
  // 문법 오류: does not even parse.
  assert.throws(() => new Function('input', 'console', mutate('ce')), { name: 'SyntaxError' })
})

// ---- comparator -------------------------------------------------------------------------------------------

test('output comparison ignores whitespace differences and nothing else', () => {
  assert.ok(sameOutput('4', '4\n'))
  assert.ok(sameOutput('1 2 3', ' 1\n2   3 '))
  assert.ok(!sameOutput('4', '5'))
  assert.ok(!sameOutput('4', ''))
  assert.ok(!sameOutput('4', '4 4'))
  assert.ok(!sameOutput('1 2', '1'))
  assert.deepEqual(tokens('  a  b\n'), ['a', 'b'])
  assert.equal(firstDifference('1 2 3', '1 2 4'), 2)
  assert.equal(firstDifference('1 2', '1 2 3'), 2)
  assert.equal(firstDifference('', ''), 0)
})

test('highlighting keeps the text exactly', () => {
  for (const code of [STARTER, mutate('ce'), 'const s = "open', '/* x', '', 'a\n\n']) assert.equal(tokenize(code).map((t) => t.text).join(''), code)
  const kinds = tokenize('for (const x of a) // c\nconsole.log(1)').map((t) => t.kind)
  assert.ok(kinds.includes('keyword') && kinds.includes('comment') && kinds.includes('call') && kinds.includes('number'))
})

// ---- the orchestrator with a scripted sandbox -------------------------------------------------------------

// The reference above already vouched for EXPECTED, so the scripted sandbox answers from it (the 50000-value case is slow to recompute).
const expectedFor = (stdin) => EXPECTED[[...Array(CASE_COUNT).keys()].find((i) => caseInput(i) === stdin)]

function scripted(overrides = {}) {
  return {
    compile: async () => ({ ok: true, ms: 0.2 }),
    prepare: async () => 3,
    run: async (_code, stdin) => ({ k: 'ok', out: expectedFor(stdin), ms: 1 }),
    dispose() {},
    ...overrides,
  }
}

const collect = async (sandbox, extra = {}) => {
  const events = []
  const verdict = await runJudge({ sandbox, code: 'x', onEvent: (e) => events.push(e), ...extra })
  return { events, verdict }
}

test('a correct solution streams compile, sandbox, ten cases, then one verdict', async () => {
  const { events, verdict } = await collect(scripted())
  assert.equal(verdict.kind, 'ac')
  assert.deepEqual(events.slice(0, 4).map((e) => `${e.stage}:${e.state}`), ['compile:run', 'compile:ok', 'sandbox:run', 'sandbox:ok'])
  const cases = events.filter((e) => e.stage === 'case')
  assert.equal(cases.length, 20)
  assert.deepEqual(cases.filter((e) => e.state === 'ok').map((e) => e.index), [...Array(10).keys()])
  assert.equal(events.at(-1).stage, 'verdict')
  assert.equal(events.filter((e) => e.stage === 'verdict').length, 1)
})

test('a wrong answer stops at that case and reports expected and got', async () => {
  const { events, verdict } = await collect(scripted({ run: async (_c, stdin) => ({ k: 'ok', out: stdin.startsWith('5\n3 3') ? '5' : expectedFor(stdin), ms: 1 }) }))
  assert.deepEqual(verdict, { kind: 'wa', passed: 2, total: 10, caseNo: 3, expected: '1', got: '5' })
  assert.deepEqual(events.filter((e) => e.stage === 'case' && e.state === 'skip').map((e) => e.index), [3, 4, 5, 6, 7, 8, 9])
})

test('time limit, runtime error and compile error verdicts', async () => {
  assert.deepEqual((await collect(scripted({ run: async () => ({ k: 'tle' }) }))).verdict, { kind: 'tle', passed: 0, total: 10, caseNo: 1 })
  assert.deepEqual((await collect(scripted({ run: async () => ({ k: 're', err: 'boom' }) }))).verdict, { kind: 're', passed: 0, total: 10, caseNo: 1, message: 'boom' })
  assert.deepEqual((await collect(scripted({ run: async () => { throw new Error('gone') } }))).verdict, { kind: 're', passed: 0, total: 10, caseNo: 1, message: 'gone' })
  const ce = await collect(scripted({ compile: async () => ({ ok: false, message: 'SyntaxError: x' }) }))
  assert.deepEqual(ce.verdict, { kind: 'ce', message: 'SyntaxError: x' })
  assert.ok(ce.events.some((e) => e.stage === 'sandbox' && e.state === 'skip'))
  const noWorker = await collect(scripted({ prepare: async () => { throw new Error('no worker') } }))
  assert.equal(noWorker.verdict.kind, 're')
  assert.equal(noWorker.verdict.caseNo, null)
})

// ---- the real sandbox page, driven over a real MessageChannel ----------------------------------------------

const SANDBOX_HTML = read('public/judge-sandbox.html')
// The page has exactly one inline script; cut it out by position (this is our own file, not filtering untrusted HTML).
const PAGE_SCRIPT = SANDBOX_HTML.slice(SANDBOX_HTML.indexOf('<script>') + '<script>'.length, SANDBOX_HTML.indexOf('</script>'))

/** Runs the sandbox page's script in a vm and returns the frame as the parent sees it. `Worker` defaults to one that runs the page's real worker source. */
function loadFrame({ silentWorker = false, parent = { name: 'parent' }, outLimit } = {}) {
  const listeners = []
  const win = {
    parent,
    addEventListener: (_type, fn) => listeners.push(fn),
    removeEventListener: (_type, fn) => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1) },
  }
  const sources = []
  class FakeBlob { constructor(parts) { this.text = parts.join('') } }
  class FakeWorker {
    constructor(url) {
      // A timer callback that throws raises the worker's error event, like a real worker: its own onerror may
      // handle it (return true); otherwise it reaches the page's onerror.
      const timer = (fn, ms) => setTimeout(() => {
        try { fn() } catch (error) {
          if (!inner.onerror?.(String(error?.message ?? error))) this.onerror?.({ message: String(error?.message ?? error), preventDefault() {} })
        }
      }, ms)
      const inner = vm.createContext({ performance, setTimeout: timer })
      this.terminated = false
      const post = (message) => queueMicrotask(() => { if (!this.terminated) this.onmessage?.({ data: message }) })
      inner.postMessage = post
      if (!silentWorker) vm.runInContext(sources[Number(url.slice(5))].text, inner)
      else post('ready')
      this.inner = inner
    }
    postMessage(data) {
      if (!silentWorker) queueMicrotask(() => this.inner.onmessage({ data }))
    }
    terminate() { this.terminated = true }
  }
  const context = vm.createContext({
    window: win, Blob: FakeBlob, Worker: FakeWorker, performance, setTimeout, clearTimeout,
    URL: { createObjectURL: (blob) => { sources.push(blob); return `blob:${sources.length - 1}` } },
  })
  // A small limit can be injected, so the edge of it is checked without writing megabytes.
  vm.runInContext(outLimit ? PAGE_SCRIPT.replace('var OUT_LIMIT = 2e6;', `var OUT_LIMIT = ${outLimit};`) : PAGE_SCRIPT, context)
  const contentWindow = {
    postMessage(message, targetOrigin, transfer) { for (const fn of [...listeners]) fn({ source: parent, data: message, ports: transfer ?? [] }) },
  }
  return { contentWindow, listeners, win, deliver: (event) => listeners.forEach((fn) => fn(event)) }
}

test('the real sandbox page and worker judge the starter and the four edits', async () => {
  const frame = loadFrame()
  const sandbox = await connectSandbox(frame, { nonce: 'n1' })
  try {
    const verdicts = {}
    for (const key of ['ok', 'wa', 'tle', 're', 'ce']) {
      if (key === 'tle') continue // an endless loop needs a real thread to interrupt; covered in the browser spec
      const code = key === 'ok' ? STARTER : mutate(key)
      verdicts[key] = (await runJudge({ sandbox, code, onEvent() {} })).kind
    }
    assert.deepEqual(verdicts, { ok: 'ac', wa: 'wa', re: 're', ce: 'ce' })
    const wa = await runJudge({ sandbox, code: mutate('wa'), onEvent() {} })
    assert.equal(wa.caseNo, 3)
    assert.equal(wa.expected, '1')
    assert.equal(wa.got, '5')
  } finally { sandbox.dispose() }
})

test('a worker that never answers is killed at the limit and reported as a time-out', async () => {
  const frame = loadFrame({ silentWorker: true })
  const sandbox = await connectSandbox(frame, { nonce: 'n2' })
  try {
    const verdict = await runJudge({ sandbox, code: 'while(true){}', onEvent() {}, limitMs: 40 })
    assert.deepEqual(verdict, { kind: 'tle', passed: 0, total: 10, caseNo: 1 })
  } finally { sandbox.dispose() }
})

test('the sandbox page takes its port only from its parent, and only once', async () => {
  const intruder = { name: 'intruder' }
  const frame = loadFrame()
  const forged = new MessageChannel()
  let readyFromForged = false
  forged.port1.onmessage = () => { readyFromForged = true }
  frame.deliver({ source: intruder, data: { t: 'coms-judge-init', nonce: 'evil' }, ports: [forged.port2] })
  frame.deliver({ source: frame.win.parent, data: { t: 'something-else', nonce: 'x' }, ports: [forged.port2] })
  frame.deliver({ source: frame.win.parent, data: { t: 'coms-judge-init', nonce: 7 }, ports: [forged.port2] })
  frame.deliver({ source: frame.win.parent, data: { t: 'coms-judge-init', nonce: 'x' }, ports: [] })
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(readyFromForged, false, 'no init from another window, with a wrong shape, or without a port is accepted')
  forged.port1.close()

  const sandbox = await connectSandbox(frame, { nonce: 'real' })
  const second = new MessageChannel()
  let secondReady = false
  second.port1.onmessage = () => { secondReady = true }
  frame.deliver({ source: frame.win.parent, data: { t: 'coms-judge-init', nonce: 'again' }, ports: [second.port2] })
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(secondReady, false, 'a second init is ignored')
  assert.equal((await sandbox.compile('const a = 1')).ok, true)
  second.port1.close()
  sandbox.dispose()
})

test('the sandbox page ignores requests on its port that lack the nonce', async () => {
  const frame = loadFrame()
  // Hand-rolled parent so the test owns both ends of the channel.
  const channel = new MessageChannel()
  const replies = []
  channel.port1.onmessage = (e) => replies.push(e.data)
  frame.contentWindow.postMessage({ t: 'coms-judge-init', nonce: 'abc' }, '*', [channel.port2])
  await new Promise((r) => setTimeout(r, 20))
  assert.deepEqual(replies, [{ nonce: 'abc', t: 'ready' }])
  channel.port1.postMessage({ t: 'compile', code: 'x', id: 1 })
  channel.port1.postMessage({ t: 'compile', code: 'x', id: 2, nonce: 'wrong' })
  channel.port1.postMessage({ t: 'compile', code: 'const ok = 1', id: 3, nonce: 'abc' })
  await new Promise((r) => setTimeout(r, 30))
  assert.deepEqual(replies.slice(1).map((r) => r.id), [3])
  channel.port1.close()
})

test('the parent ignores replies that carry the wrong nonce or an unknown request id', async () => {
  const hostile = new MessageChannel()
  let port
  const frame = {
    contentWindow: {
      postMessage(message, _origin, transfer) {
        port = transfer[0]
        port.onmessage = (e) => {
          const { id, nonce } = e.data
          // Forged answers first: wrong nonce, right nonce but unknown id, then the real one.
          port.postMessage({ nonce: 'forged', t: 'compiled', id, ok: false, message: 'forged' })
          port.postMessage({ nonce, t: 'compiled', id: id + 99, ok: false, message: 'unknown id' })
          port.postMessage({ nonce, t: 'compiled', id, ok: true, ms: 1 })
        }
        port.postMessage({ nonce: 'forged', t: 'ready' })
        port.postMessage({ nonce: message.nonce, t: 'ready' })
      },
    },
  }
  const sandbox = await connectSandbox(frame, { nonce: 'right', backupMs: 200 })
  assert.deepEqual(await sandbox.compile('x'), { ok: true, ms: 1 })
  sandbox.dispose()
  port.close()
  hostile.port1.close()
  hostile.port2.close()
  assert.equal(isOwnReply({ nonce: 'a', t: 'x' }, 'a'), true)
  assert.equal(isOwnReply({ nonce: 'b', t: 'x' }, 'a'), false)
  assert.equal(isOwnReply(null, 'a'), false)
  assert.equal(isOwnReply('a', 'a'), false)
})

test('a sandbox that never answers is reported, not waited for', async () => {
  const frame = { contentWindow: { postMessage(_m, _o, transfer) { transfer[0].onmessage = () => {} } } }
  await assert.rejects(connectSandbox(frame, { readyTimeoutMs: 30 }), /응답하지 않습니다/)
  await assert.rejects(connectSandbox({ contentWindow: null }), /화면이 없습니다/)
})

// ---- output limit, infrastructure failures, one way of building the function, strict replies -----------------

test('output is cut at the limit while it is written: one huge write ends as 출력 초과', async () => {
  const frame = loadFrame()
  const sandbox = await connectSandbox(frame, { nonce: 'ole' })
  try {
    const one = await runJudge({ sandbox, code: "console.log('x '.repeat(5e6))", onEvent() {} })
    assert.deepEqual(one, { kind: 'ole', passed: 0, total: 10, caseNo: 1 })
    const many = await runJudge({ sandbox, code: "for (let i = 0; i < 1e6; i++) console.log('y'.repeat(100))", onEvent() {} })
    assert.equal(many.kind, 'ole')
    // The parent keeps at most the limit even if a frame sent more.
    const frameOver = { contentWindow: { postMessage(m, _o, t) { const port = t[0]; port.onmessage = (e) => port.postMessage({ nonce: m.nonce, t: 'result', id: e.data.id, k: 'ok', out: 'z'.repeat(3e6), ms: 1 }); port.postMessage({ nonce: m.nonce, t: 'ready' }) } } }
    const loud = await connectSandbox(frameOver, { nonce: 'big', backupMs: 30 })
    // An oversize reply is dropped, not trimmed: the request runs out of time instead.
    await assert.rejects(loud.run('x', '', 30), (error) => error instanceof SandboxError)
    loud.dispose()
  } finally { sandbox.dispose() }
})

test('output past the limit is settled at once, also from a timer, and a line that ends exactly at the limit is fine', async () => {
  const frame = loadFrame({ outLimit: 20 })
  const sandbox = await connectSandbox(frame, { nonce: 'edge' })
  try {
    const run = (code) => sandbox.run(code, '', 200)
    // 9 + newline + 10 = 20: exactly the limit, still fine. One more character is over.
    const two = await run("console.log('a'.repeat(9)); console.log('b'.repeat(10))")
    assert.equal(two.k, 'ok')
    assert.equal(two.out, `${'a'.repeat(9)}\n${'b'.repeat(10)}`)
    const one = await run("console.log('a'.repeat(20))")
    assert.equal(one.k, 'ok')
    assert.equal(one.out.length, 20)
    assert.equal((await run("console.log('a'.repeat(21))")).k, 'ole')
    assert.equal((await run("console.log('a'.repeat(9)); console.log('b'.repeat(11))")).k, 'ole')
    // The newline between two lines counts, arguments are cut where they cross the limit.
    assert.equal((await run("console.log('a'.repeat(10), 'b'.repeat(10))")).k, 'ole')
    // From a timer: the worker's own stop signal must not turn into a runtime error.
    assert.equal((await run("setTimeout(() => { for (;;) console.log('x'.repeat(1e6)) }, 0)")).k, 'ole')
  } finally { sandbox.dispose() }
})

test('code and error text have size limits', async () => {
  const frame = loadFrame()
  const sandbox = await connectSandbox(frame, { nonce: 'cap' })
  try {
    const long = await sandbox.compile(`const a = ${'1'.repeat(30000)}`)
    assert.equal(long.ok, false)
    assert.match(long.message, /너무 깁니다/)
    const verdict = await runJudge({ sandbox, code: `throw new Error('${'e'.repeat(5000)}')`, onEvent() {} })
    assert.equal(verdict.kind, 're')
    assert.ok(verdict.message.length <= 300)
  } finally { sandbox.dispose() }
})

test('a sandbox that fails is an infrastructure error, not a compile error, and asks for a fresh frame', async () => {
  for (const [name, overrides] of [
    ['compile', { compile: async () => { throw new SandboxError() } }],
    ['prepare', { prepare: async () => { throw new SandboxError() } }],
    ['run', { run: async () => { throw new SandboxError() } }],
  ]) {
    let calls = 0
    const { verdict } = await collect(scripted(overrides), { onSandboxError: () => { calls++ } })
    assert.equal(verdict.kind, 're', name)
    assert.equal(verdict.caseNo, null, name)
    assert.equal(verdict.infra, true, name)
    assert.match(verdictLabel(verdict), /격리 실행기 오류/, name)
    assert.equal(calls, 1, name)
  }
  // A failure between two cases (the next worker cannot start) ends the run too, instead of being swallowed.
  let prepares = 0
  const { verdict } = await collect(scripted({ prepare: async () => { if (++prepares > 1) throw new SandboxError(); return 3 } }))
  assert.equal(verdict.kind, 're')
  assert.equal(verdict.passed, 1)
  // The visitor's own mistakes keep their verdicts and never ask for a new frame.
  let asked = 0
  const ce = await collect(scripted({ compile: async () => ({ ok: false, message: 'SyntaxError: x' }) }), { onSandboxError: () => { asked++ } })
  assert.equal(ce.verdict.kind, 'ce')
  assert.equal(asked, 0)
})

test('a request that times out closes the sandbox and the next request fails at once', async () => {
  const silent = { contentWindow: { postMessage(m, _o, t) { t[0].onmessage = () => {}; t[0].postMessage({ nonce: m.nonce, t: 'ready' }) } } }
  const sandbox = await connectSandbox(silent, { nonce: 'quiet', backupMs: 30 })
  await assert.rejects(sandbox.compile('x'), (error) => error instanceof SandboxError)
  const start = Date.now()
  await assert.rejects(sandbox.prepare(), (error) => error instanceof SandboxError)
  assert.ok(Date.now() - start < 25, 'a closed sandbox answers immediately')
})

test('the function is built the same way when checking and running: const self is a compile error in both', async () => {
  const frame = loadFrame()
  const sandbox = await connectSandbox(frame, { nonce: 'same' })
  try {
    const code = 'const self = 1\nconsole.log(self)'
    assert.equal((await sandbox.compile(code)).ok, false)
    // A syntax error the worker meets by itself is a compile error too, not a runtime error.
    assert.deepEqual(await sandbox.run(code, '', 100).then((r) => r.k), 'ce')
    const verdict = await runJudge({ sandbox: { ...sandbox, compile: async () => ({ ok: true, ms: 0 }) }, code, onEvent() {} })
    assert.equal(verdict.kind, 'ce')
  } finally { sandbox.dispose() }
})

test('replies must be of the type the request waits for and well-formed; the time-out is not cancelled by junk', async () => {
  const replies = (id, nonce) => [
    { nonce, t: 'prepared', id, ok: true, ms: 1 },
    { nonce, t: 'compiled', id, ok: 'yes' },
    { nonce, t: 'compiled', id: 1.5, ok: true },
    { nonce, t: 'compiled', id, ok: true, ms: 7 },
  ]
  const frame = { contentWindow: { postMessage(m, _o, t) { const port = t[0]; port.onmessage = (e) => { for (const r of replies(e.data.id, m.nonce)) port.postMessage(r) }; port.postMessage({ nonce: m.nonce, t: 'ready' }) } } }
  const sandbox = await connectSandbox(frame, { nonce: 'strict', backupMs: 200 })
  assert.deepEqual(await sandbox.compile('x'), { ok: true, ms: 7 })
  sandbox.dispose()
  const junkOnly = { contentWindow: { postMessage(m, _o, t) { const port = t[0]; port.onmessage = (e) => port.postMessage({ nonce: m.nonce, t: 'compiled', id: e.data.id, ok: 'yes' }); port.postMessage({ nonce: m.nonce, t: 'ready' }) } } }
  const stuck = await connectSandbox(junkOnly, { nonce: 'junk', backupMs: 40 })
  await assert.rejects(stuck.compile('x'), (error) => error instanceof SandboxError)
})

// ---- the sandbox contract: visitor code never gets the site's origin ---------------------------------------

function* sourceFiles(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) yield* sourceFiles(path)
    else if (/\.(ts|tsx)$/.test(name)) yield path
  }
}

test('the shared home judge frame is sandboxed without allow-same-origin and is not a srcdoc frame', () => {
  assert.equal(SANDBOX_ATTRIBUTE, 'allow-scripts')
  assert.equal(SANDBOX_URL, '/judge-sandbox.html')
  const dir = new URL('../src/pages/study/exercises/liveJudge', import.meta.url).pathname
  let frameSeen = false
  for (const path of [...sourceFiles(dir), 'src/pages/home/kit/JudgePanel.tsx']) {
    const text = readFileSync(path, 'utf8')
    const code = text.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')
    assert.doesNotMatch(code, /allow-same-origin/, `${path} must not allow the site's origin`)
    assert.doesNotMatch(code, /srcDoc|srcdoc/, `${path}: srcdoc frames inherit the site CSP`)
    assert.doesNotMatch(code, /new Worker\(|createObjectURL/, `${path}: workers belong in the sandbox page, never in the site's origin`)
    if (/<iframe/.test(code)) {
      frameSeen = true
      assert.match(code, /sandbox=\{SANDBOX_ATTRIBUTE\}/, 'the iframe takes its sandbox attribute from the one tested constant')
      assert.match(code, /src=\{SANDBOX_URL\}/)
    }
  }
  assert.ok(frameSeen, 'the home judge renders the sandbox iframe')
})

test('nginx serves the sandbox page with its own sandboxed CSP and leaves the site CSP alone', () => {
  const nginx = read('nginx.frontend.conf')
  const block = nginx.match(/location = \/judge-sandbox\.html \{([^}]*)\}/)?.[1] ?? ''
  assert.ok(block, 'exact-match location for the sandbox page')
  assert.ok(nginx.indexOf('location = /judge-sandbox.html') < nginx.indexOf('location / {'), 'must precede the SPA fallback')
  assert.doesNotMatch(block, /security-headers\.conf/)
  assert.match(block, /Content-Security-Policy "sandbox allow-scripts;/)
  assert.doesNotMatch(block, /allow-same-origin/)
  assert.match(block, /connect-src 'none'/)
  assert.match(block, /worker-src blob:/)
  assert.match(block, /default-src 'none'/)
  const site = read('security-headers.conf')
  assert.match(site, /script-src 'self';/)
  assert.doesNotMatch(site, /unsafe-eval|worker-src [^;]*blob:/, 'the site CSP gains neither eval nor blob workers')
  assert.match(site, /frame-src 'self' /, "the existing frame-src 'self' already admits the sandbox page")
  assert.match(read('vite.config.js'), /judge-sandbox\\\.html/, 'the service worker must not serve the SPA shell for it')
  assert.match(SANDBOX_HTML, /e\.source !== window\.parent/)
})

// ---- the map's data ----------------------------------------------------------------------------------------

test('vite dev and preview send the sandbox page the same CSP as nginx', () => {
  const nginx = read('nginx.frontend.conf').match(/location = \/judge-sandbox\.html \{[\s\S]*?Content-Security-Policy "([^"]+)"/)[1]
  const vite = read('vite.config.js').match(/JUDGE_SANDBOX_CSP = "([^"]+)"/)[1]
  assert.equal(vite, nginx)
  assert.match(read('vite.config.js'), /configurePreviewServer: judgeSandboxHeaders/)
  assert.match(read('.github/workflows/ci.yml'), /judge-sandbox\.html \| grep -i "content-security-policy: sandbox allow-scripts"/)
})

test('the map lists every numbered problem the judge runs', () => {
  const runnerNumbers = Object.keys(JSON.parse(read('runner/numbered-problems.json'))).map(Number).sort((a, b) => a - b)
  const { cells, topics } = buildAlgorithmCells(numberedExercises)
  assert.deepEqual(cells.map((cell) => cell.number), runnerNumbers)
  assert.ok(cells.length >= 700)
  assert.ok(cells.every((cell) => cell.title && cell.to === `/study/algorithms/${cell.number}` && Number.isInteger(cell.tier)))
  assert.ok(topics.length > 0 && topics.length <= 14)
  assert.ok(cells.some((cell) => cell.number === 12002 && cell.title === '가장 긴 증가하는 부분 수열'))
  assert.deepEqual(topTopics([{ topics: ['a', 'b'] }, { topics: ['b'] }, { topics: ['c'] }], 2), ['b', 'a'])
})

test('CTF cells take the public catalog entries as they are', () => {
  const cells = buildCtfCells([
    { id: 'web-1', number: 4, title: '로그인 우회', category: 'WEB', difficulty: 'BEGINNER', points: 1, summary: '', solvedCount: 0, tier: 3 },
    { id: 'rev-2', title: '뒤집기', category: 'REVERSING', difficulty: 'ADVANCED', points: 1, summary: '', solvedCount: 0, tier: 12, votes: 5, votedTier: 14 },
  ])
  assert.equal(cells[0].to, '/study/ctf/4')
  assert.equal(cells[1].to, '/study/ctf/rev-2')
  assert.deepEqual(cells.map((c) => c.tier), [3, 14])
  assert.deepEqual([1, 5, 6, 10, 11, 16, 20, 21, 30, 0].map(brightness), [0, 0, 1, 1, 2, 3, 3, 4, 4, 0])
})

test('map cells are as bright as the list says: voted tiers count, and CTF names carry their number', () => {
  const entries = [{ number: 1, problem: { title: 'a', level: 1, difficultyTier: 3, topics: [] } }, { number: 2, problem: { title: 'b', level: 1, difficultyTier: 3, topics: [] } }]
  const plain = buildAlgorithmCells(entries).cells
  const voted = buildAlgorithmCells(entries, { 2: { votedTier: 17 } }).cells
  assert.deepEqual(plain.map((c) => c.tier), [3, 3])
  assert.deepEqual(voted.map((c) => c.tier), [3, 17])
  const [numbered, unnumbered] = buildCtfCells([
    { id: 'w', number: 4, title: '로그인', category: 'WEB', difficulty: 'BEGINNER', points: 1, summary: '', solvedCount: 0, tier: 3 },
    { id: 'r', title: '뒤집기', category: 'REVERSING', difficulty: 'BEGINNER', points: 1, summary: '', solvedCount: 0, tier: 3 },
  ])
  assert.match(numbered.label, /^CTF 4번 로그인 /)
  assert.match(unnumbered.label, /^CTF 뒤집기 /)
})

// ---- the map's view and the zone's scope --------------------------------------------------------------------

test('the map view: visitors tilt, members lie flat, a stored choice wins, forced-flat never tilts', () => {
  assert.equal(VIEW_KEY, 'kwcoms-problem-map-view:v1')
  assert.equal(resolveView(null, false, false), 'tilt')
  assert.equal(resolveView(null, true, false), 'flat')
  assert.equal(resolveView('flat', false, false), 'flat')
  assert.equal(resolveView('tilt', true, false), 'tilt')
  assert.equal(resolveView('garbage', true, false), 'flat')
  // <= 640px, reduced motion and perf lite all arrive as forcedFlat, whatever was stored
  assert.equal(resolveView('tilt', false, true), 'flat')
  assert.equal(resolveView(null, false, true), 'flat')
})

test('a cell lights once when it was solved since the last visit; the first visit pulses nothing', () => {
  assert.deepEqual(freshSince(null, ['a1', 'a2']), [])
  assert.deepEqual(freshSince(['a1'], ['a1', 'a2', 'a3']), ['a2', 'a3'])
  assert.deepEqual(freshSince(['a1', 'a2'], ['a1']), [])
})

test('the A4 tokens stay inside .judge-zone and the zone wraps only the algorithm and CTF routes', () => {
  const css = read('src/pages/study/exercises/judge-zone.css').replace(/\/\*[\s\S]*?\*\//g, '')
  const selectors = [...css.matchAll(/(?:^|\})\s*([^{}]+)\{/g)].map((m) => m[1].trim())
  assert.ok(selectors.length > 5)
  for (const selector of selectors) {
    for (const part of selector.replace(/:is\([^)]*\)/g, ':is()').split(',')) assert.match(part.trim(), /^(:root(\[[^\]]*\])? )?\.judge-zone\b/, `unscoped selector: ${part.trim()}`)
  }
  for (const file of ['liveJudge/problem-map.css', 'liveJudge/map-fold.css']) {
    const text = read(`src/pages/study/exercises/${file}`).replace(/\/\*[\s\S]*?\*\//g, '').replace(/@keyframes[^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '')
    for (const m of text.matchAll(/(?:^|\})\s*([^{}@]+)\{/g)) {
      for (const part of m[1].split(',')) assert.match(part.trim(), /^(:root[^ ]* )?\.judge-zone\b/, `${file}: unscoped selector: ${part.trim()}`)
    }
  }
  const app = read('src/App.tsx')
  const zone = app.slice(app.indexOf('<Route element={<JudgeZone />}>'), app.indexOf('</Route>', app.indexOf('<Route element={<JudgeZone />}>')))
  const paths = [...zone.matchAll(/path="([^"]+)"/g)].map((m) => m[1])
  assert.ok(paths.length >= 9)
  assert.ok(paths.every((path) => path.startsWith('/study/algorithms') || path.startsWith('/study/ctf')), paths.join(' '))
})

test('the algorithm hub has no visitor live judge or reserved slot', () => {
  const page = read('src/pages/study/exercises/AlgorithmPage.tsx')
  const styles = read('src/pages/study/exercises/judge-zone.css')
  assert.doesNotMatch(page, /LiveJudge|judge-live|liveNumber/)
  assert.doesNotMatch(styles, /judge-live/)
  assert.match(page, /<ProblemMap /)
  assert.match(page, /<section className="judge-catalog-list"/)
})
