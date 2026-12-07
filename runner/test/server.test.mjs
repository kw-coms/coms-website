import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { createRateLimiter } from '../limits.mjs';
import { createRunnerServer, listenRunner, resolveSocketPath, resolveStateFile, validateRequest, MAX_BODY_BYTES, clientIp, rateLimitPerMinute } from '../server.mjs';

const good = { lang: 'python', code: 'print(1)', stdin: 'hello' };
const maxFields = { lang: 'python', code: 'x'.repeat(60 * 1024) + '\n'.repeat(4 * 1024), tests: ['a'.repeat(16 * 1024), 'b'.repeat(16 * 1024)] };
const escapedOverLimit = { ...maxFields, code: '"'.repeat(64 * 1024) };
async function listenOrSkip(t, server) {
  try { await listenRunner(server, { port: 0, socketPath: '', host: '127.0.0.1' }); return true; }
  catch (error) { if (error.code !== 'EPERM') throw error; t.skip('socket listen is unavailable in this sandbox'); return false; }
}

const result = { ok: true, stage: 'run', stdout: '1\n', stderr: '', exitCode: 0, signal: null, timedOut: false, truncated: false, timeMs: 1, diagnostics: [] };

test('validation counts UTF-8 bytes and rejects invalid shapes', () => {
  assert.equal(validateRequest(good), null);
  assert.equal(validateRequest({ ...good, lang: 'cpp' }), null);
  assert.equal(validateRequest({ ...good, lang: 'javascript' }), null);
  for (const body of [null, [], { ...good, lang: 'js' }, { ...good, code: '한'.repeat(22_000) }, { ...good, stdin: '한'.repeat(6_000) }, { ...good, stdin: 1 }]) assert.ok(validateRequest(body));
  assert.equal(MAX_BODY_BYTES, 112 * 1024);
  assert.throws(() => rateLimitPerMinute('0'));
});

test('production proxy allows the runner body limit', async () => {
  const config = await readFile(new URL('../../nginx.frontend.conf', import.meta.url), 'utf8');
  const route = config.match(/location = \/study\/api\/run \{([\s\S]*?)proxy_pass/);
  assert.ok(route, 'runner proxy location must exist');
  assert.match(route[1], /client_max_body_size\s+112k;/);
});

test('max-size valid JSON fits the body cap', () => {
  assert.equal(validateRequest(maxFields), null);
  assert.ok(Buffer.byteLength(JSON.stringify(maxFields)) > 96 * 1024);
  assert.ok(Buffer.byteLength(JSON.stringify(maxFields)) <= MAX_BODY_BYTES);
  assert.equal(validateRequest(escapedOverLimit), null, 'field limits alone permit escaped JSON beyond the body cap');
  assert.ok(Buffer.byteLength(JSON.stringify(escapedOverLimit)) > MAX_BODY_BYTES);
});

test('request handler accepts max fields and rejects escaped body overflow without a listening socket', async () => {
  const accepted = [];
  const server = createRunnerServer({ executor: async body => { accepted.push(body); return result; }, logger() {},
    limiter: { take: () => true, close() {} }, queue: { submit: job => job() } });
  const request = (body, contentLength = true) => new Promise(resolve => {
    const json = JSON.stringify(body);
    const incoming = Readable.from([Buffer.from(json)]);
    incoming.method = 'POST'; incoming.url = '/study/api/run'; incoming.complete = true;
    incoming.socket = { remoteAddress: '127.0.0.1' };
    incoming.headers = { 'content-type': 'application/json', ...(contentLength ? { 'content-length': String(Buffer.byteLength(json)) } : {}) };
    const response = { destroyed: false, setHeader() {}, writeHead(status) { this.status = status; },
      end(payload) { resolve({ status: this.status, payload: JSON.parse(payload) }); } };
    server.emit('request', incoming, response);
  });
  const acceptedResponse = await request(maxFields);
  assert.equal(acceptedResponse.status, 200);
  assert.deepEqual(accepted, [maxFields]);
  for (const contentLength of [true, false]) {
    const rejectedResponse = await request(escapedOverLimit, contentLength);
    assert.equal(rejectedResponse.status, 400);
    assert.equal(rejectedResponse.payload.error, 'rejected');
  }
  assert.equal(accepted.length, 1);
});

test('multi-case validation enforces shape, count, per-case and aggregate UTF-8 limits', () => {
  const multi = { lang: 'python', code: 'print(input())', tests: ['a', 'b'] };
  assert.equal(validateRequest(multi), null);
  assert.equal(validateRequest({ ...multi, tests: ['한'.repeat(5_461)] }), null); // 16,383 bytes
  assert.equal(validateRequest({ ...multi, tests: ['x'.repeat(16_384), 'y'.repeat(16_384)] }), null);
  for (const tests of [undefined, null, 'one', {}, [], Array(1), Array(11).fill(''), [1], ['ok', null],
    ['한'.repeat(5_462)], ['x'.repeat(16_384), 'y'.repeat(16_384), 'z']]) {
    assert.match(validateRequest({ ...multi, tests }), /테스트 입력/, String(tests));
  }
  assert.match(validateRequest({ ...multi, stdin: '' }), /함께 보낼 수 없어요/);
});

test('HTTP multi-case request is one queued, rate-limited and in-flight run', async t => {
  const received = [], releases = [];
  let takes = 0, submissions = 0;
  const server = createRunnerServer({ trustProxy: true, logger() {},
    limiter: { take() { takes++; return takes <= 2; }, close() {} },
    queue: { submit(job) { submissions++; return job(); } },
    executor: body => { received.push(body); return new Promise(resolve => releases.push(() => resolve({ ...result, results: [] }))); },
  });
  if (!await listenOrSkip(t, server)) return;
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/study/api/run`;
  const post = body => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-runner-client': 'alice' }, body: JSON.stringify(body) });
  const multi = { lang: 'python', code: 'print(input())', tests: ['a', 'b', 'c'] };
  const first = post(multi);
  while (!releases.length) await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(received, [multi]);
  assert.equal(submissions, 1);
  const concurrent = await post(multi);
  assert.equal(concurrent.status, 429);
  assert.equal((await concurrent.json()).error, 'busy');
  assert.equal(submissions, 1);
  releases[0]();
  const response = await first;
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).results, []);
  assert.equal(takes, 2);
  assert.equal((await post(multi)).status, 429);
  assert.equal(submissions, 1);
});

test('HTTP rejects malformed multi-case requests before the executor', async t => {
  let runs = 0;
  const server = createRunnerServer({ logger() {}, limiter: { take: () => true, close() {} }, executor: async () => { runs++; return result; } });
  if (!await listenOrSkip(t, server)) return;
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/study/api/run`;
  for (const body of [
    { lang: 'c', code: 'int main(){}', stdin: '', tests: [''] },
    { lang: 'c', code: 'int main(){}', tests: [] },
    { lang: 'c', code: 'int main(){}', tests: ['x'.repeat(16_385)] },
  ]) {
    const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal(response.status, 400);
    const payload = await response.json();
    assert.equal(payload.error, 'rejected');
    assert.match(payload.messageKo, /[가-힣]/);
  }
  assert.equal(runs, 0);
});

test('proxy header only trusted at rightmost valid hop', () => {
  const request = { headers: { 'x-forwarded-for': '1.2.3.4, 2001:db8::1' }, socket: { remoteAddress: '127.0.0.1' } };
  assert.equal(clientIp(request), '127.0.0.1');
  assert.equal(clientIp(request, true), '2001:db8:0:0::/64');
  request.headers['x-forwarded-for'] = '1.2.3.4, bogus';
  assert.equal(clientIp(request, true), '127.0.0.1');
});

test('HTTP accepts valid run, rejects bad input and logs metadata only', async t => {
  const logs = [], received = [];
  const server = createRunnerServer({ executor: async body => { received.push(body); return result; }, logger: entry => logs.push(entry), limiter: { take: () => true, close() {} } });
  if (!await listenOrSkip(t, server)) return;
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  assert.deepEqual(await (await fetch(`${base}/study/api/health`)).json(), { ok: true });
  let response = await fetch(`${base}/study/api/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(good) });
  assert.equal(response.status, 200); assert.deepEqual(await response.json(), result);
  assert.deepEqual(received, [good]);
  response = await fetch(`${base}/study/api/run`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' });
  assert.equal(response.status, 400);
  response = await fetch(`${base}/study/api/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' });
  assert.equal(response.status, 400);
  const oversized = JSON.stringify({ ...good, padding: 'x'.repeat(MAX_BODY_BYTES) });
  response = await fetch(`${base}/study/api/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: oversized });
  assert.equal(response.status, 400); // Content-Length preflight.
  const { Readable } = await import('node:stream');
  response = await fetch(`${base}/study/api/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: Readable.from([oversized.slice(0, 100), oversized.slice(100)]), duplex: 'half' });
  assert.equal(response.status, 400); // Chunked body crossing the cap.
  assert.equal(JSON.stringify(logs).includes(good.code), false);
  assert.equal(JSON.stringify(logs).includes(good.stdin), false);
});

test('HTTP accepts max-size valid JSON and rejects larger JSON', async t => {
  const accepted = [];
  const server = createRunnerServer({ executor: async body => { accepted.push(body); return result; }, logger() {}, limiter: { take: () => true, close() {} } });
  if (!await listenOrSkip(t, server)) return;
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/study/api/run`;
  let response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(maxFields) });
  assert.equal(response.status, 200);
  assert.equal(accepted.length, 1);
  response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(escapedOverLimit) });
  assert.ok([400, 413].includes(response.status));
  assert.equal(accepted.length, 1);
});

test('HTTP 429 distinguishes rate limit and busy', async t => {
  const server = createRunnerServer({ executor: async () => result, logger() {}, limiter: { take: () => false, close() {} } });
  if (!await listenOrSkip(t, server)) return;
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const response = await fetch(`${base}/study/api/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(good) });
  assert.equal(response.status, 429); assert.equal((await response.json()).error, 'rate-limited');
  const busy = createRunnerServer({ logger() {}, limiter: { take: () => true, close() {} }, queue: { submit: () => null } });
  if (!await listenOrSkip(t, busy)) return;
  t.after(() => new Promise(resolve => busy.close(resolve)));
  const response2 = await fetch(`http://127.0.0.1:${busy.address().port}/study/api/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(good) });
  assert.equal(response2.status, 429); assert.equal((await response2.json()).error, 'busy');
});

test('HTTP queue holds eight waiting requests and rejects the next', async t => {
  const { createRunQueue } = await import('../limits.mjs');
  const queue = createRunQueue();
  const releases = [];
  const server = createRunnerServer({
    queue, logger() {}, limiter: { take: () => true, close() {} }, trustProxy: true,
    executor: () => new Promise(resolve => releases.push(() => resolve(result))),
  });
  if (!await listenOrSkip(t, server)) return;
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/study/api/run`;
  let n = 0;
  const submit = () => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-runner-client': `member${n++}` }, body: JSON.stringify(good) });
  const accepted = Array.from({ length: 9 }, submit);
  const deadline = Date.now() + 3000;
  while (queue.stats().queued !== 8 && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 5));
  assert.deepEqual(queue.stats(), { active: 1, queued: 8 });
  const busy = await submit();
  assert.equal(busy.status, 429);
  assert.equal((await busy.json()).error, 'busy');
  for (let i = 0; i < 9; i++) {
    while (releases.length <= i) await new Promise(resolve => setImmediate(resolve));
    releases[i]();
    assert.equal((await accepted[i]).status, 200);
  }
});


test('health endpoint reports executor cleanup failure', async t => {
  const server = createRunnerServer({ healthCheck: () => false, logger() {}, limiter: { take: () => true, close() {} } });
  if (!await listenOrSkip(t, server)) return;
  t.after(() => new Promise(resolve => server.close(resolve)));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/study/api/health`);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { ok: false });
});

test('Unix socket refuses active and non-socket paths, recovers stale inode', async t => {
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { createServer: createNetServer } = await import('node:net');
  const { spawn } = await import('node:child_process');
  const dir = await mkdtemp(join(tmpdir(), 'study-socket-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'run.sock');
  const active = createNetServer();
  try { await new Promise((resolve, reject) => { active.once('error', reject); active.listen(path, resolve); }); }
  catch (error) { if (error.code !== 'EPERM') throw error; t.skip('Unix sockets unavailable in this sandbox'); return; }
  const runner = createRunnerServer({ logger() {}, limiter: { take: () => true, close() {} } });
  await assert.rejects(listenRunner(runner, { socketPath: path, socketDir: dir }), /already exists/);
  await new Promise(resolve => active.close(resolve));
  await rm(path, { force: true });
  await writeFile(path, 'not a socket');
  await assert.rejects(listenRunner(runner, { socketPath: path, socketDir: dir }), /already exists/);
  await rm(path, { force: true });
  const child = spawn(process.execPath, ['-e', "const n=require('node:net');n.createServer().listen(process.argv[1],()=>console.log('ready'))", path], { stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((resolve, reject) => { child.stdout.once('data', resolve); child.once('error', reject); });
  child.kill('SIGKILL');
  await new Promise(resolve => child.once('close', resolve));
  await listenRunner(runner, { socketPath: path, socketDir: dir });
  assert.equal(runner.address(), path);
  await new Promise(resolve => runner.close(resolve));
});

test('poisoned runner answers 503 unavailable and signals fatal via onFatal', async t => {
  let fatal = 0, healthy = true;
  const server = createRunnerServer({ healthCheck: () => healthy, onFatal: () => { fatal++; }, logger() {}, limiter: { take: () => true, close() {} },
    executor: async () => { healthy = false; throw new Error('Job files survived cleanup'); } });
  if (!await listenOrSkip(t, server)) return;
  t.after(() => new Promise(resolve => server.close(resolve)));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/study/api/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lang: 'python', code: 'print(1)' }) });
  assert.equal(response.status, 503); assert.equal((await response.json()).error, 'unavailable'); assert.equal(fatal, 1);
});

test('denied client gets 429 before the queue; a poisoning request is passed to onFatal with its ip', async t => {
  let ran = 0, fatalIp;
  const denied = new Set();
  const server = createRunnerServer({ healthCheck: () => ran === 0, onFatal: ({ key }) => { fatalIp = key; denied.add(key); }, logger() {}, limiter: { take: () => true, close() {} },
    denyList: { has: key => denied.has(key), remainingSeconds: () => 321 }, executor: async () => { ran++; throw new Error('cleanup'); } });
  if (!await listenOrSkip(t, server)) return;
  t.after(() => new Promise(resolve => server.close(resolve)));
  const post = () => fetch(`http://127.0.0.1:${server.address().port}/study/api/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lang: 'python', code: 'print(1)' }) });
  assert.equal((await post()).status, 503); assert.equal(fatalIp, 'ip:127.0.0.1');
  const second = await post();
  assert.equal(second.status, 429); assert.equal(second.headers.get('retry-after'), '321'); assert.equal(ran, 1);
});

test('member key: header required behind the proxy, validated, prefixed; one in-flight request per member', async t => {
  const { clientKey } = await import('../server.mjs');
  const request = headers => ({ headers, socket: { remoteAddress: '10.0.0.5' } });
  assert.equal(clientKey(request({ 'x-runner-client': 'u_42-A' }), true), 'm:u_42-A');
  for (const bad of [undefined, '', 'a b', 'x'.repeat(65), 'a;b', '../x', 'é']) assert.equal(clientKey(request({ 'x-runner-client': bad }), true), null, String(bad));
  assert.equal(clientKey(request({}), false), 'ip:10.0.0.5');
  const releases = [], seen = [];
  const server = createRunnerServer({ trustProxy: true, logger: entry => seen.push(entry), limiter: { take: () => true, close() {} },
    executor: () => new Promise(resolve => releases.push(() => resolve(result))) });
  if (!await listenOrSkip(t, server)) return;
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/study/api/run`;
  const post = member => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...(member ? { 'x-runner-client': member } : {}) }, body: JSON.stringify(good) });
  assert.equal((await post()).status, 401); assert.equal((await post('bad key')).status, 401);
  const first = post('alice');
  while (!releases.length) await new Promise(resolve => setImmediate(resolve));
  const again = await post('alice');
  assert.equal(again.status, 429); assert.equal((await again.json()).error, 'busy');
  releases[0](); assert.equal((await first).status, 200);
  assert.ok(seen.every(e => e.client === undefined || /^[0-9a-f]{8}$/.test(e.client)));
  assert.ok(!JSON.stringify(seen).includes('alice'));
});

test('LISTEN_SOCKET and DENYLIST_FILE are confined to their directories', () => {
  assert.equal(resolveSocketPath('/run/coms-study/run.sock'), '/run/coms-study/run.sock');
  assert.equal(resolveStateFile('/var/lib/coms-study/denylist.json'), '/var/lib/coms-study/denylist.json');
  for (const bad of ['/etc/passwd', '/run/coms-study/../x.sock', '/run/coms-study/sub/a.sock', '/run/coms-studyx/a.sock', '/tmp/a.sock', '/run/coms-study/a.txt', '']) {
    assert.throws(() => resolveSocketPath(bad), /LISTEN_SOCKET must be/, bad);
  }
  for (const bad of ['/etc/passwd', '/var/lib/coms-study/../x.json', '/var/lib/coms-study/sub/a.json', '/tmp/denylist.json', '/var/lib/coms-study/a.sock']) {
    assert.throws(() => resolveStateFile(bad), /DENYLIST_FILE must be/, bad);
  }
});

test('a request refused for its headers does not use up the member run budget', async t => {
  const runner = createRunnerServer({ logger() {}, trustProxy: true, executor: async () => ({ ok: true, stage: 'run', stdout: '', stderr: '', exitCode: 0, signal: null, timedOut: false, truncated: false, timeMs: 1, diagnostics: [] }),
    limiter: createRateLimiter({ limit: 2 }) });
  if (!await listenOrSkip(t, runner)) return;
  const post = (headers) => fetch(`http://127.0.0.1:${runner.address().port}/study/api/run`, { method: 'POST', headers: { 'x-runner-client': 'member1', ...headers }, body: JSON.stringify({ lang: 'python', code: 'print(1)' }) });
  for (let i = 0; i < 5; i++) assert.equal((await post({ 'content-type': 'text/plain' })).status, 400);
  assert.equal((await post({ 'content-type': 'application/json' })).status, 200);
  assert.equal((await post({ 'content-type': 'application/json' })).status, 200);
  assert.equal((await post({ 'content-type': 'application/json' })).status, 429);
  await new Promise(resolve => runner.close(resolve));
});

test('progress submissions: judged runs are recorded with context, verification is not, endpoint auth and 400s', async t => {
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { createJudgeProgress } = await import('../judge-progress.mjs');
  const directory = await mkdtemp(join(tmpdir(), 'coms-server-progress-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const judgeProgress = createJudgeProgress({ directory: join(directory, 'p') });
  const numberedProblems = { 1100: { langs: ['python'], cases: [{ stdin: '', expected: '1' }, { stdin: '', expected: '2' }] } };
  let stdout = '1\n';
  const executor = async () => ({ ok: true, stage: 'run', timeMs: 7.4, diagnostics: [], results: [
    { stdout: '1\n', exitCode: 0, signal: null, timedOut: false, truncated: false },
    { stdout, exitCode: 0, signal: null, timedOut: false, truncated: false }] });
  const server = createRunnerServer({ trustProxy: true, logger() {}, limiter: { take: () => true, close() {} }, executor, numberedProblems, judgeProgress });
  if (!await listenOrSkip(t, server)) return;
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/study/api`;
  const run = body => fetch(`${base}/run`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-runner-client': 'alice' }, body: JSON.stringify(body) });
  const history = (query, member = 'alice') => fetch(`${base}/progress${query}`, { headers: member ? { 'x-runner-client': member } : {} });
  assert.equal((await run({ lang: 'python', code: 'x', problemNumber: 1100 })).status, 200);
  stdout = '2\n';
  assert.equal((await run({ lang: 'python', code: 'x', problemNumber: 1100 })).status, 200);
  const body = await (await history('?view=submissions')).json();
  assert.deepEqual(body.submissions.map(entry => [entry.verdict, entry.passed, entry.total, entry.context, entry.lang, entry.number, entry.timeMs]),
    [['accepted', 2, 2, 'practice', 'python', 1100, 7], ['wrong', 1, 2, 'practice', 'python', 1100, 7]]);
  assert.deepEqual(Object.keys(body.submissions[0]).sort(), ['at', 'context', 'id', 'lang', 'number', 'passed', 'timeMs', 'total', 'verdict']);
  assert.equal((await (await history('?view=submissions&problem=1100')).json()).submissions.length, 2);
  assert.deepEqual(await (await history('?view=submissions&problem=1')).json(), { submissions: [] });
  assert.deepEqual(await (await history('?view=submissions', 'bob')).json(), { submissions: [] });
  const summary = await (await history('')).json();
  assert.deepEqual(summary, { solved: [1100], solvedToday: 1, streak: 1 });
  for (const query of ['?view=other', '?problem=1100', '?view=submissions&problem=0', '?view=submissions&problem=abc',
    '?view=submissions&problem=-1', '?view=submissions&problem=1.5', '?view=submissions&problem=99999999999999999999', '?view=submissions&problem=']) {
    const response = await history(query);
    assert.equal(response.status, 400, query);
    assert.equal((await response.json()).error, 'rejected');
  }
  assert.equal((await history('?view=submissions', null)).status, 401);
});
