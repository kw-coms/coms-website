// coms-labd (labd/labd.mjs): argument assembly, the allow-list, id checks, request framing, the socket directory
// checks, admission, cancellation and the janitor. docker is a stub everywhere: no test starts a real container.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { connect } from 'node:net';
import * as realFs from 'node:fs';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, existsSync, mkdirSync, symlinkSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  confined, createLabd, createLabdServer, instanceDir, runArgs, LAB_UID, MAX_BODY_BYTES, MAX_CONNECTIONS, MAX_SKEW_MS,
  MIN_AVAILABLE_BYTES,
} from '../labd/labd.mjs';

const SECRET = Buffer.alloc(32, 7);
const T0 = 1_800_000_000_000;
const ID = '0123456789abcdef';
const OTHER = 'fedcba9876543210';
// Built at run time: no flag-shaped literal sits in the repository.
const FLAG = `COMS{${'0'.repeat(32)}}`;
const SECCOMP = '/opt/coms-labd/seccomp.json';

const nonce = () => randomBytes(16).toString('hex');

/** A signed request line; a fresh nonce unless the body names one (undefined leaves it out). */
function sign(body, secret = SECRET) {
  const bytes = Buffer.from(JSON.stringify({ nonce: nonce(), ...body }));
  return Buffer.concat([Buffer.from(createHmac('sha256', secret).update(bytes).digest('hex') + ' '), bytes]);
}

const tick = () => new Promise(resolve => setTimeout(resolve, 5));
async function until(condition) {
  for (let i = 0; i < 400 && !condition(); i++) await tick();
  assert.ok(condition(), 'condition never held');
}

/**
 * A labd over temp directories with a docker stub that records every call and lists `containers`. `lab(dir)` is what
 * the "container" does to its socket directory when `docker run` returns; by default it makes lab.sock. `hold(args)`
 * may return a promise the stub waits for before answering.
 */
function harness({
  images = { sample: { tag: '1', kind: 'web' } }, containers = [], memory = 8 * 2 ** 30, probe = async () => true, now = () => T0,
  runFails = false, lab = dir => writeFileSync(join(dir, 'lab.sock'), ''), socketUid = LAB_UID, volumes = 'null', inspectFails = false,
  hold = () => null, readyTimeoutMs = 300, maxSeen, startBudgetMs, socketRootStat = { blocks: 100, bfree: 100, files: 100, ffree: 100 },
  stuck = [],
} = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'labd-'));
  const socketRoot = join(dir, 'sockets');
  const flagDir = join(dir, 'flags');
  mkdirSync(socketRoot);
  mkdirSync(flagDir);
  const imagesFile = join(dir, 'images.json');
  writeFileSync(imagesFile, JSON.stringify(images));
  const calls = [];
  const load = { now: 0, max: 0 };
  const execFile = (file, args, options, callback) => {
    calls.push({ file, args, options });
    load.max = Math.max(load.max, ++load.now);
    const answer = (...result) => { load.now--; callback(...result); };
    Promise.resolve(hold(args)).then(() => {
      if (args[0] === 'ps') return answer(null, containers.map(c => [c.name ?? `coms-ctflab-${c.instanceId}`, c.instanceId, c.labId, c.expiresAt, c.state].join('\t')).join('\n') + '\n', '');
      if (args[0] === 'image') return inspectFails ? answer(new Error('inspect'), '', 'Error: No such image') : answer(null, `${volumes}\n`, '');
      if (args[0] === 'run') {
        if (runFails) return answer(Object.assign(new Error('failed'), { code: 125 }), '', 'docker: Error response from daemon');
        try { lab(/source=([^,]+),target=\/run\/lab$/.exec(args.find(arg => arg.endsWith('target=/run/lab')))[1]); }
        catch { /* a stop removed the directory while this run was in flight */ }
      }
      if (args[0] === 'rm' && !containers.some(c => args[2] === `coms-ctflab-${c.instanceId}`)) return answer(new Error('rm'), '', 'Error: No such container: x');
      answer(null, '', '');
    });
  };
  const fs = {
    ...realFs,
    // chown to the lab gid needs membership of that group, which a test runner does not have.
    chownSync: () => {},
    // Nor can it make a socket owned by the lab uid: a plain file named lab.sock stands in for one.
    lstatSync: (path, ...rest) => {
      const stat = realFs.lstatSync(path, ...rest);
      return path.endsWith('/lab.sock') && stat.isFile() ? { ...stat, isSocket: () => true, uid: socketUid } : stat;
    },
    // The lab socket mount, as full as the test says.
    statfsSync: () => ({ type: 0x01021994, bsize: 4096, bavail: socketRootStat.bfree, ...socketRootStat }),
    // A directory a lab made that labd cannot enter (mkdir -m 0700 as uid 65532): removing it fails.
    rmSync: (path, options) => {
      if (stuck.some(id => path === join(socketRoot, id))) throw Object.assign(new Error('permission denied'), { code: 'EACCES' });
      return realFs.rmSync(path, options);
    },
  };
  const logs = [];
  const labd = createLabd({
    secret: SECRET, imagesFile, seccompFile: SECCOMP, socketRoot, flagDir, execFile, fs, now, probe, readyTimeoutMs, maxSeen, startBudgetMs,
    memAvailable: typeof memory === 'function' ? memory : () => memory, log: entry => logs.push(entry),
  });
  return { labd, calls, load, logs, socketRoot, flagDir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

const pair = (args, flag) => args[args.indexOf(flag) + 1];
const all = (args, flag) => args.flatMap((arg, i) => (arg === flag ? [args[i + 1]] : []));
const removed = calls => calls.filter(call => call.args[0] === 'rm').map(call => call.args[2]);
const startOf = (labd, instanceId = ID) => labd.start({ labId: 'sample', instanceId, flag: FLAG }).then(() => 'ok', error => error.code);

test('every docker run carries every limit, the labels and nothing else from the caller', () => {
  for (const [kind, memory] of [['web', '96m'], ['oracle', '128m'], ['network', '192m']]) {
    const args = runArgs({ labId: 'sample', instanceId: ID, image: 'coms-ctflab-sample:1', kind, expiresAt: T0, seccompFile: SECCOMP, flagFile: `/run/coms-labd-flags/${ID}`, socketDir: `/run/coms-ctflab/${ID}` });
    assert.equal(args[0], 'run');
    assert.equal(pair(args, '--network'), 'none');
    assert.ok(args.includes('--read-only'));
    assert.equal(pair(args, '--tmpfs'), '/tmp:rw,noexec,nosuid,nodev,size=16m');
    assert.equal(pair(args, '--cap-drop'), 'ALL');
    assert.deepEqual(all(args, '--security-opt'), ['no-new-privileges:true', `seccomp=${SECCOMP}`]);
    assert.equal(pair(args, '--user'), `${LAB_UID}:${LAB_UID}`);
    assert.notEqual(LAB_UID, 0);
    assert.equal(pair(args, '--pids-limit'), '64');
    assert.equal(pair(args, '--memory'), memory);
    assert.equal(pair(args, '--memory-swap'), memory);
    assert.equal(pair(args, '--cpus'), '0.25');
    assert.equal(pair(args, '--ipc'), 'private');
    assert.equal(pair(args, '--shm-size'), '1m');
    assert.deepEqual(all(args, '--ulimit'), ['nofile=1024:1024', 'core=0:0', 'memlock=65536:65536']);
    assert.equal(pair(args, '--oom-score-adj'), '1000');
    assert.equal(pair(args, '--log-driver'), 'json-file');
    assert.deepEqual(all(args, '--log-opt'), ['max-size=1m', 'max-file=2']);
    assert.equal(pair(args, '--cgroup-parent'), 'coms-labs.slice');
    assert.equal(pair(args, '--pull'), 'never');
    assert.deepEqual(all(args, '--label'), [`coms.ctflab.instance=${ID}`, 'coms.ctflab.lab=sample', `coms.ctflab.expires=${T0}`]);
    assert.deepEqual(all(args, '--mount'), [
      `type=bind,source=/run/coms-labd-flags/${ID},target=/run/flag,readonly`,
      `type=bind,source=/run/coms-ctflab/${ID},target=/run/lab`,
    ]);
    assert.equal(args.at(-1), 'coms-ctflab-sample:1', 'the image is last: no command or argument follows it');
    for (const forbidden of ['-e', '--env', '--env-file', '--privileged', '--cap-add', '-v', '--volume', '--device', '--pid', '--userns', '-p', '--publish'])
      assert.ok(!args.includes(forbidden), forbidden);
  }
  assert.throws(() => runArgs({ labId: 'sample', instanceId: ID, image: 'x', kind: 'gpu', expiresAt: T0, seccompFile: SECCOMP, flagFile: '/a', socketDir: '/b' }));
  assert.throws(() => runArgs({ labId: 'sample', instanceId: ID, image: 'x', kind: 'web', expiresAt: T0, seccompFile: SECCOMP, flagFile: '/a,readonly=false', socketDir: '/b' }));
});

test('a start runs the allow-listed image with every limit; the flag is a 0440 file, never an argument', async () => {
  const modesAtProbe = [];
  const h = harness({ probe: async socket => { modesAtProbe.push(statSync(join(socket, '..')).mode & 0o777); return true; } });
  try {
    assert.deepEqual(await h.labd.handle(sign({ op: 'start', ts: T0, labId: 'sample', instanceId: ID, flag: FLAG })), { ok: true });
    assert.deepEqual(h.calls.find(call => call.args[0] === 'image').args, ['image', 'inspect', '--format', '{{json .Config.Volumes}}', 'coms-ctflab-sample:1']);
    const run = h.calls.find(call => call.args[0] === 'run');
    assert.equal(run.file, 'docker');
    assert.equal(run.options.shell, false);
    assert.deepEqual(Object.keys(run.options.env), ['PATH'], 'docker inherits no DOCKER_* variable');
    const dir = join(h.socketRoot, ID);
    const flagFile = join(h.flagDir, ID);
    assert.deepEqual(run.args, runArgs({ labId: 'sample', instanceId: ID, image: 'coms-ctflab-sample:1', kind: 'web',
      expiresAt: T0 + 60 * 60_000, seccompFile: SECCOMP, flagFile, socketDir: dir }));
    assert.ok(!run.args.some(arg => arg.includes(FLAG) || arg.includes(FLAG.slice(0, 5))));
    assert.equal(readFileSync(flagFile, 'utf8'), FLAG);
    assert.equal(statSync(flagFile).mode & 0o777, 0o440);
    assert.deepEqual(modesAtProbe, [0o750], 'the directory is closed before the first connection');
    assert.equal(statSync(dir).mode & 0o777, 0o750);
  } finally { h.cleanup(); }
});

test('the socket directory is refused, the container stopped and the files removed for a link, an extra entry, a subdirectory or a wrong owner', async () => {
  const cases = {
    symlink: { lab: dir => symlinkSync(`../${OTHER}/lab.sock`, join(dir, 'lab.sock')) },
    'extra entry': { lab: dir => { writeFileSync(join(dir, 'lab.sock'), ''); writeFileSync(join(dir, 'extra'), ''); } },
    subdirectory: { lab: dir => { writeFileSync(join(dir, 'lab.sock'), ''); mkdirSync(join(dir, 'sub')); } },
    'wrong owner': { socketUid: 1000 },
  };
  for (const [name, options] of Object.entries(cases)) {
    const probed = [];
    const h = harness({ ...options, probe: async socket => { probed.push(socket); return true; } });
    try {
      // Another member's lab, which the link points at.
      mkdirSync(join(h.socketRoot, OTHER));
      writeFileSync(join(h.socketRoot, OTHER, 'lab.sock'), '');
      assert.equal(await startOf(h.labd), 'not-ready', name);
      assert.deepEqual(probed, [], `${name}: never connected`);
      assert.deepEqual(removed(h.calls), [`coms-ctflab-${ID}`], name);
      assert.ok(!existsSync(join(h.socketRoot, ID)), name);
      assert.ok(!existsSync(join(h.flagDir, ID)), name);
      assert.ok(existsSync(join(h.socketRoot, OTHER, 'lab.sock')), `${name}: the other lab is untouched`);
    } finally { h.cleanup(); }
  }
});

test('a lab missing from the allow-list, listed with a bad tag or kind, or whose image declares a VOLUME is refused before docker runs it', async () => {
  let h = harness({ images: { sample: { tag: '1', kind: 'web' }, badtag: { tag: '1;rm', kind: 'web' }, nokind: { tag: '1' } } });
  try {
    for (const labId of ['other', 'badtag', 'nokind', 'constructor'])
      assert.deepEqual(await h.labd.handle(sign({ op: 'start', ts: T0, labId, instanceId: ID, flag: FLAG })), { ok: false, error: 'unknown-lab' }, labId);
    assert.equal(h.calls.length, 0);
  } finally { h.cleanup(); }
  for (const [options, code] of [[{ volumes: '{"/data":{}}' }, 'bad-image'], [{ inspectFails: true }, 'unknown-lab']]) {
    h = harness(options);
    try {
      assert.equal(await startOf(h.labd), code);
      assert.deepEqual(h.calls.map(call => call.args[0]), ['image']);
    } finally { h.cleanup(); }
  }
});

test('bad lab ids, instance ids, flags, nonces and extra or missing fields are refused before docker runs', async () => {
  const h = harness();
  try {
    const bad = [
      { labId: 'Sample' }, { labId: '../sample' }, { labId: 's' }, { labId: 'x'.repeat(33) }, { labId: 7 },
      { instanceId: '0123456789ABCDEF' }, { instanceId: '0123456789abcde' }, { instanceId: '../../etc/passwd' }, { instanceId: `${ID}/..` }, { instanceId: null },
      { flag: 'COMS{A}' }, { flag: 'flag' }, { flag: `${FLAG}\n` },
      { image: 'alpine' }, { args: ['--privileged'] }, { memory: '8g' }, { '': 1 }, { flag: undefined },
      { nonce: undefined }, { nonce: 'xyz' }, { nonce: nonce().toUpperCase() }, { nonce: 7 },
    ];
    for (const change of bad) {
      const body = { op: 'start', ts: T0, labId: 'sample', instanceId: ID, flag: FLAG, ...change };
      assert.deepEqual(await h.labd.handle(sign(body)), { ok: false, error: 'bad-request' }, JSON.stringify(change));
    }
    for (const instanceId of ['ABCDEF0123456789', '..', '0123456789abcdef0'])
      assert.deepEqual(await h.labd.handle(sign({ op: 'stop', ts: T0, instanceId })), { ok: false, error: 'bad-request' });
    for (const op of ['run', 'exec', '__proto__', 'constructor'])
      assert.deepEqual(await h.labd.handle(sign({ op, ts: T0 })), { ok: false, error: 'bad-request' });
    // [""].join() === [].join(): the field check compares the sets, not their joined names.
    assert.deepEqual(await h.labd.handle(sign({ op: 'list', ts: T0, '': '' })), { ok: false, error: 'bad-request' });
    assert.equal(h.calls.length, 0);
  } finally { h.cleanup(); }
});

test('the socket path stays directly inside the socket root, and environment paths under their fixed roots', () => {
  assert.equal(instanceDir('/run/coms-ctflab', ID), `/run/coms-ctflab/${ID}`);
  for (const id of ['..', '../x', `${ID}/../..`, '', 'abc', ID.toUpperCase(), `${ID}\u0000`]) assert.throws(() => instanceDir('/run/coms-ctflab', id));
  assert.equal(confined('/etc/coms-labd/images.json', '/etc/coms-labd'), '/etc/coms-labd/images.json');
  assert.equal(confined('/run/coms-labd/./labd.sock', '/run/coms-labd'), '/run/coms-labd/labd.sock');
  for (const path of ['/etc/coms-labd/../shadow', '/etc/coms-labdx/images.json', '/etc/coms-labd', 'images.json', '/tmp/images.json'])
    assert.throws(() => confined(path, '/etc/coms-labd'), path);
});

test('a missing, malformed, wrong, old, future or replayed MAC is refused; the same request with a new nonce is not', async () => {
  const h = harness();
  try {
    const body = Buffer.from(JSON.stringify({ op: 'list', ts: T0, nonce: nonce() }));
    const good = createHmac('sha256', SECRET).update(body).digest('hex');
    const line = mac => Buffer.concat([Buffer.from(`${mac} `), body]);
    assert.deepEqual(await h.labd.handle(body), { ok: false, error: 'bad-mac' }, 'no MAC at all');
    assert.deepEqual(await h.labd.handle(line('')), { ok: false, error: 'bad-mac' });
    assert.deepEqual(await h.labd.handle(line(good.slice(0, 63))), { ok: false, error: 'bad-mac' });
    assert.deepEqual(await h.labd.handle(line(good.toUpperCase())), { ok: false, error: 'bad-mac' });
    assert.deepEqual(await h.labd.handle(line(`${good.slice(0, 63)}${good[63] === '0' ? '1' : '0'}`)), { ok: false, error: 'bad-mac' });
    assert.deepEqual(await h.labd.handle(sign({ op: 'list', ts: T0 }, Buffer.alloc(32, 8))), { ok: false, error: 'bad-mac' }, 'another secret');
    assert.deepEqual(await h.labd.handle(sign({ op: 'list', ts: T0 - MAX_SKEW_MS - 1 })), { ok: false, error: 'stale' });
    assert.deepEqual(await h.labd.handle(sign({ op: 'list', ts: T0 + MAX_SKEW_MS + 1 })), { ok: false, error: 'stale' });
    assert.deepEqual(await h.labd.handle(sign({ op: 'list' })), { ok: false, error: 'stale' });
    assert.deepEqual(await h.labd.handle(sign({ op: 'list', ts: String(T0) })), { ok: false, error: 'stale' });
    assert.equal(h.calls.length, 0);
    assert.deepEqual(await h.labd.handle(line(good)), { ok: true, instances: [] });
    assert.deepEqual(await h.labd.handle(line(good)), { ok: false, error: 'replayed' });
    assert.deepEqual(await h.labd.handle(sign({ op: 'list', ts: T0 })), { ok: true, instances: [] }, 'same op and ms, new nonce');
    assert.deepEqual(await h.labd.handle(sign({ op: 'list', ts: T0 - MAX_SKEW_MS })), { ok: true, instances: [] });
  } finally { h.cleanup(); }
});

test('the replay cache is capped: full means busy, and expired entries make room again', async () => {
  let clock = T0;
  const h = harness({ maxSeen: 2, now: () => clock });
  try {
    assert.equal((await h.labd.handle(sign({ op: 'list', ts: clock }))).ok, true);
    assert.equal((await h.labd.handle(sign({ op: 'list', ts: clock }))).ok, true);
    assert.deepEqual(await h.labd.handle(sign({ op: 'list', ts: clock })), { ok: false, error: 'busy' });
    clock += 2 * MAX_SKEW_MS + 1;
    assert.equal((await h.labd.handle(sign({ op: 'list', ts: clock }))).ok, true);
  } finally { h.cleanup(); }
});

test('the server refuses a long line before assembling it, cuts off a slow client and caps its connections', async () => {
  const h = harness();
  const dir = mkdtempSync(join(tmpdir(), 'labd-s-'));
  const path = join(dir, 'l.sock');
  const server = createLabdServer(h.labd, { readDeadlineMs: 150 });
  try {
    assert.equal(server.maxConnections, MAX_CONNECTIONS);
    const big = { op: 'list', ts: T0, pad: 'x'.repeat(MAX_BODY_BYTES) };
    assert.deepEqual(await h.labd.handle(sign(big)), { ok: false, error: 'too-large' });
    await new Promise(resolve => server.listen(path, resolve));
    const ask = payload => new Promise((resolve, reject) => {
      const client = connect(path);
      let answer = '';
      client.on('data', chunk => { answer += chunk; });
      client.on('end', () => resolve(JSON.parse(answer)));
      client.on('error', reject);
      client.write(payload);
    });
    assert.deepEqual(await ask(Buffer.concat([sign(big), Buffer.from('\n')])), { ok: false, error: 'too-large' });
    assert.deepEqual(await ask(Buffer.alloc(MAX_BODY_BYTES + 100, 0x61)), { ok: false, error: 'too-large' }, 'no newline, still answered');
    assert.deepEqual(await ask(Buffer.concat([sign({ op: 'pressure', ts: T0 }), Buffer.from('\n')])), {
      ok: true, running: 0, starting: 0, maxRunning: 8, memAvailableBytes: 8 * 2 ** 30, minAvailableBytes: MIN_AVAILABLE_BYTES,
      socketRootUse: 0, accepting: true,
    });
    // One byte every 40 ms keeps an idle timeout alive forever; the read deadline still ends the connection.
    const began = Date.now();
    await new Promise(resolve => {
      const client = connect(path);
      const drip = setInterval(() => client.write('a'), 40);
      client.on('error', () => {});
      client.on('close', () => { clearInterval(drip); resolve(); });
    });
    assert.ok(Date.now() - began < 1000, 'closed by the read deadline');
    assert.equal(h.calls.filter(call => call.args[0] !== 'ps').length, 0);
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
    h.cleanup();
  }
});

test('docker is only ever run as execFile("docker", [...]) without a shell, at most four at a time', async () => {
  const source = readFileSync(new URL('../labd/labd.mjs', import.meta.url), 'utf8');
  assert.match(source, /import \{ execFile as nodeExecFile \} from 'node:child_process';/);
  assert.ok(!/(?<![.\w])(exec|execSync|spawn|spawnSync|fork)\s*\(/.test(source), 'only execFile runs a process');
  assert.ok(!/shell:\s*true/.test(source), 'no shell option');
  const ids = ['1', '2', '3', '4', '5', '6'].map(digit => digit.repeat(16));
  const held = [];
  const h = harness({
    containers: [{ instanceId: ID, labId: 'sample', expiresAt: T0 + 1, state: 'running' }],
    hold: args => (args[0] === 'rm' && args[2] !== `coms-ctflab-${ID}` ? new Promise(resolve => held.push(resolve)) : null),
  });
  try {
    await h.labd.handle(sign({ op: 'stop', ts: T0, instanceId: ID }));
    await h.labd.handle(sign({ op: 'list', ts: T0 + 1 }));
    await h.labd.handle(sign({ op: 'start', ts: T0 + 2, labId: 'sample', instanceId: OTHER, flag: FLAG }));
    assert.deepEqual(h.calls[0].args, ['rm', '--force', `coms-ctflab-${ID}`]);
    const stops = ids.map(instanceId => h.labd.stop({ instanceId }));
    await until(() => held.length === 4);
    await tick();
    assert.equal(held.length, 4, 'two stops wait for a slot');
    for (let released = 0; released < ids.length; released++) {
      await until(() => held.length > 0);
      held.shift()();
    }
    await Promise.all(stops.map(stop => stop.catch(() => {})));
    assert.equal(h.load.max, 4);
    for (const call of h.calls) {
      assert.equal(call.file, 'docker');
      assert.ok(Array.isArray(call.args));
      assert.equal(call.options.shell, false);
    }
  } finally { h.cleanup(); }
});

test('admission counts distinct instances across docker ps, starts in flight and recent starts, and ignores containers that are not ours', async () => {
  const six = ['1', '2', '3', '4', '5', '6'].map(digit => ({ instanceId: digit.repeat(16), labId: 'sample', expiresAt: T0 + 1, state: 'running' }));
  // Not ours: the right label but another name.
  const foreign = { name: 'something-else', instanceId: 'dddddddddddddddd', labId: 'sample', expiresAt: T0 + 1, state: 'running' };
  const containers = [...six, foreign];
  let answerFirst;
  const first = new Promise(resolve => { answerFirst = resolve; });
  const h = harness({
    containers,
    lab: dir => {
      writeFileSync(join(dir, 'lab.sock'), '');
      containers.push({ instanceId: dir.slice(-16), labId: 'sample', expiresAt: T0 + 1, state: 'running' });
    },
    probe: async socket => (socket.includes(ID) ? first : true),
  });
  try {
    assert.deepEqual((await h.labd.list()).map(instance => instance.instanceId), six.map(instance => instance.instanceId));
    const firstStart = startOf(h.labd);
    await until(() => containers.some(c => c.instanceId === ID));
    // Six running, the first start's container listed and in flight: seven places, so one more fits.
    assert.equal(await startOf(h.labd, 'bbbbbbbbbbbbbbbb'), 'ok');
    assert.equal(await startOf(h.labd, 'cccccccccccccccc'), 'busy');
    // A start that `docker ps` has not seen yet still holds its place for a minute.
    containers.splice(containers.findIndex(c => c.instanceId === 'bbbbbbbbbbbbbbbb'), 1);
    assert.equal(await startOf(h.labd, 'cccccccccccccccc'), 'busy');
    answerFirst(true);
    assert.equal(await firstStart, 'ok');
    assert.equal(await startOf(h.labd, ID), 'exists');
  } finally { h.cleanup(); }
});

test('a stop cancels a start in flight: during docker run, and while the lab is still coming up', async () => {
  let finishRun;
  let h = harness({ hold: args => (args[0] === 'run' ? new Promise(resolve => { finishRun = resolve; }) : null) });
  try {
    const started = startOf(h.labd);
    await until(() => finishRun);
    assert.deepEqual(await h.labd.stop({ instanceId: ID }), {});
    finishRun();
    assert.equal(await started, 'cancelled');
    assert.deepEqual(h.calls.at(-1).args, ['rm', '--force', `coms-ctflab-${ID}`], 'the container docker run made late is removed');
    assert.ok(!existsSync(join(h.socketRoot, ID)));
    assert.ok(!existsSync(join(h.flagDir, ID)));
  } finally { h.cleanup(); }
  let probes = 0;
  h = harness({ probe: async () => { probes++; return false; }, now: Date.now, readyTimeoutMs: 20_000 });
  try {
    const started = startOf(h.labd);
    await until(() => probes > 0);
    const stoppedAt = Date.now();
    await h.labd.stop({ instanceId: ID });
    assert.equal(await started, 'cancelled');
    assert.ok(Date.now() - stoppedAt < 2000, 'the wait for the lab ends at once');
    assert.ok(!existsSync(join(h.socketRoot, ID)));
  } finally { h.cleanup(); }
});

test('the cap, low memory, a failed run and a lab that never answers are refused and leave nothing behind', async () => {
  const eight = Array.from({ length: 8 }, (_, i) => ({ instanceId: `${i}`.repeat(16), labId: 'sample', expiresAt: T0 + 1, state: 'running' }));
  let h = harness({ containers: eight });
  try {
    assert.equal(await startOf(h.labd), 'busy');
  } finally { h.cleanup(); }
  for (const memory of [MIN_AVAILABLE_BYTES - 1, NaN]) {
    h = harness({ memory });
    try {
      assert.equal(await startOf(h.labd), 'low-memory');
    } finally { h.cleanup(); }
  }
  for (const [options, code] of [[{ runFails: true }, 'docker-failed'], [{ probe: async () => false, now: Date.now }, 'not-ready'], [{ lab: () => {}, now: Date.now }, 'not-ready']]) {
    h = harness(options);
    try {
      assert.equal(await startOf(h.labd), code);
      assert.ok(!existsSync(join(h.socketRoot, ID)));
      assert.ok(!existsSync(join(h.flagDir, ID)));
      assert.deepEqual(removed(h.calls), [`coms-ctflab-${ID}`]);
    } finally { h.cleanup(); }
  }
});

test('the janitor stops expired and dead containers, everything when memory is low, and removes orphan files', async () => {
  const fresh = { instanceId: '1111111111111111', labId: 'sample', expiresAt: T0 + 1, state: 'running' };
  const expired = { instanceId: '2222222222222222', labId: 'sample', expiresAt: T0, state: 'running' };
  const exited = { instanceId: '3333333333333333', labId: 'sample', expiresAt: T0 + 1, state: 'exited' };
  const unlabelled = { instanceId: '4444444444444444', labId: 'sample', expiresAt: NaN, state: 'running' };
  let h = harness({ containers: [fresh, expired, exited, unlabelled] });
  try {
    mkdirSync(join(h.socketRoot, fresh.instanceId));
    writeFileSync(join(h.socketRoot, fresh.instanceId, 'lab.sock'), '');
    mkdirSync(join(h.socketRoot, 'aaaaaaaaaaaaaaaa'));
    writeFileSync(join(h.flagDir, 'aaaaaaaaaaaaaaaa'), FLAG);
    writeFileSync(join(h.flagDir, 'not-an-instance'), 'kept');
    await h.labd.sweep();
    assert.deepEqual(removed(h.calls), [expired, exited, unlabelled].map(c => `coms-ctflab-${c.instanceId}`));
    assert.ok(existsSync(join(h.socketRoot, fresh.instanceId, 'lab.sock')), 'a live container keeps its socket directory');
    assert.ok(!existsSync(join(h.socketRoot, 'aaaaaaaaaaaaaaaa')));
    assert.ok(!existsSync(join(h.flagDir, 'aaaaaaaaaaaaaaaa')));
    assert.ok(existsSync(join(h.flagDir, 'not-an-instance')));
  } finally { h.cleanup(); }
  h = harness({ containers: [fresh], memory: 2 * 2 ** 30 - 1 });
  try {
    await h.labd.sweep();
    assert.deepEqual(removed(h.calls), [`coms-ctflab-${fresh.instanceId}`]);
  } finally { h.cleanup(); }
});

test('the janitor closes every surviving lab directory and stops labs whose directory fails the checks', async () => {
  const running = digit => ({ instanceId: digit.repeat(16), labId: 'sample', expiresAt: T0 + 1, state: 'running' });
  const [good, linked, crowded, missing] = ['1', '2', '3', '4'].map(running);
  const h = harness({ containers: [good, linked, crowded, missing] });
  try {
    for (const instance of [good, linked, crowded]) {
      mkdirSync(join(h.socketRoot, instance.instanceId));
      chmodSync(join(h.socketRoot, instance.instanceId), 0o770);
    }
    writeFileSync(join(h.socketRoot, good.instanceId, 'lab.sock'), '');
    symlinkSync(`../${good.instanceId}/lab.sock`, join(h.socketRoot, linked.instanceId, 'lab.sock'));
    writeFileSync(join(h.socketRoot, crowded.instanceId, 'lab.sock'), '');
    writeFileSync(join(h.socketRoot, crowded.instanceId, 'more'), '');
    await h.labd.sweep();
    assert.deepEqual(removed(h.calls), [linked, crowded, missing].map(c => `coms-ctflab-${c.instanceId}`));
    assert.equal(statSync(join(h.socketRoot, good.instanceId)).mode & 0o777, 0o750);
    assert.ok(existsSync(join(h.socketRoot, good.instanceId, 'lab.sock')));
  } finally { h.cleanup(); }
});

test('the janitor leaves the files of a start that ended while its docker ps ran', async () => {
  // The stub never lists the new container: the janitor's docker ps answers as if it ran before the container existed.
  const h = harness();
  try {
    assert.equal(await startOf(h.labd), 'ok');
    await h.labd.sweep();
    assert.ok(existsSync(join(h.socketRoot, ID, 'lab.sock')));
    assert.ok(existsSync(join(h.flagDir, ID)));
  } finally { h.cleanup(); }
});

test('the janitor does not stop a container docker ps saw half-made when its start finished meanwhile', async () => {
  const expired = { instanceId: '2222222222222222', labId: 'sample', expiresAt: T0, state: 'running' };
  const containers = [expired];
  let answer;
  const answered = new Promise(resolve => { answer = resolve; });
  let releaseRm;
  const h = harness({
    containers,
    lab: dir => {
      writeFileSync(join(dir, 'lab.sock'), '');
      containers.push({ instanceId: ID, labId: 'sample', expiresAt: T0 + 60 * 60_000, state: 'created' });
    },
    probe: () => answered,
    hold: args => (args[0] === 'rm' && args[2] === `coms-ctflab-${expired.instanceId}` ? new Promise(resolve => { releaseRm = resolve; }) : null),
  });
  try {
    const started = startOf(h.labd);
    await until(() => containers.length === 2);
    // docker ps lists the new container as "created"; the janitor is busy stopping another one when the start ends.
    const swept = h.labd.sweep();
    await until(() => releaseRm);
    answer(true);
    assert.equal(await started, 'ok');
    releaseRm();
    await swept;
    assert.deepEqual(removed(h.calls), [`coms-ctflab-${expired.instanceId}`]);
    assert.ok(existsSync(join(h.flagDir, ID)));
  } finally { h.cleanup(); }
});

test('a janitor run slower than a minute keeps the files of a start that ended after its docker ps', async () => {
  let clock = T0;
  const expired = { instanceId: '2222222222222222', labId: 'sample', expiresAt: T0, state: 'running' };
  let releaseRm;
  const h = harness({
    containers: [expired], now: () => clock,
    hold: args => (args[0] === 'rm' && args[2] === `coms-ctflab-${expired.instanceId}` ? new Promise(resolve => { releaseRm = resolve; }) : null),
  });
  try {
    // The stub never lists the new container: the janitor's docker ps ran before it existed.
    assert.equal(await startOf(h.labd), 'ok');
    const swept = h.labd.sweep();
    await until(() => releaseRm);
    clock += 61_000;
    releaseRm();
    await swept;
    assert.ok(existsSync(join(h.socketRoot, ID, 'lab.sock')));
    assert.ok(existsSync(join(h.flagDir, ID)));
  } finally { h.cleanup(); }
});

test('a start gives up waiting for a docker slot at its deadline, before spawning anything', async () => {
  const held = [];
  const h = harness({ now: Date.now, startBudgetMs: 200, hold: args => (args[0] === 'rm' ? new Promise(resolve => held.push(resolve)) : null) });
  try {
    const stops = ['1', '2', '3', '4'].map(digit => h.labd.stop({ instanceId: digit.repeat(16) }));
    await until(() => held.length === 4);
    const began = Date.now();
    const code = await Promise.race([startOf(h.labd), new Promise(resolve => setTimeout(() => resolve('still waiting'), 1500))]);
    assert.equal(code, 'busy');
    assert.ok(Date.now() - began < 1000);
    assert.deepEqual(h.calls.map(call => call.args[0]), ['rm', 'rm', 'rm', 'rm'], 'nothing spawned for the start');
    held.forEach(release => release());
    await Promise.all(stops.map(stop => stop.catch(() => {})));
  } finally { h.cleanup(); }
});

test('a start cancelled while it waits for a docker slot never spawns docker run', async () => {
  const held = [];
  let h;
  let stops;
  h = harness({
    // Admission asks for memory: that is the moment four slow stops take every docker slot.
    memory: () => { stops ??= ['1', '2', '3', '4'].map(digit => h.labd.stop({ instanceId: digit.repeat(16) })); return 8 * 2 ** 30; },
    hold: args => (args[0] === 'rm' && args[2] !== `coms-ctflab-${ID}` ? new Promise(resolve => held.push(resolve)) : null),
  });
  try {
    const started = startOf(h.labd);
    await until(() => held.length === 4 && existsSync(join(h.flagDir, ID)));
    await tick();
    const stopped = h.labd.stop({ instanceId: ID });
    held.forEach(release => release());
    assert.equal(await started, 'cancelled');
    await stopped;
    await Promise.all(stops.map(stop => stop.catch(() => {})));
    assert.ok(!h.calls.some(call => call.args[0] === 'run'), 'docker run never spawned');
    assert.ok(!existsSync(join(h.socketRoot, ID)));
  } finally { h.cleanup(); }
});

test('a lab socket mount over half full, by bytes or by inodes, refuses new starts and shows in pressure', async () => {
  for (const [stat, expected] of [
    [{ blocks: 100, bfree: 49, files: 100, ffree: 100 }, 'busy'],
    [{ blocks: 100, bfree: 100, files: 100, ffree: 40 }, 'busy'],
    [{ blocks: 100, bfree: 50, files: 100, ffree: 50 }, 'ok'],
  ]) {
    const h = harness({ socketRootStat: stat });
    try {
      const use = Math.max(1 - stat.bfree / stat.blocks, 1 - stat.ffree / stat.files);
      assert.equal((await h.labd.pressure()).socketRootUse, use);
      assert.equal((await h.labd.pressure()).accepting, expected === 'ok');
      assert.equal(await startOf(h.labd), expected, JSON.stringify(stat));
      assert.equal(h.calls.some(call => call.args[0] === 'run'), expected === 'ok');
      assert.equal(h.logs.some(entry => entry.event === 'socket-root-full'), expected === 'busy');
    } finally { h.cleanup(); }
  }
});

test('files labd cannot remove are logged once per instance, not every minute', async () => {
  const pinned = 'aaaaaaaaaaaaaaaa';
  const h = harness({ stuck: [pinned] });
  try {
    mkdirSync(join(h.socketRoot, pinned));
    for (let run = 0; run < 3; run++) await h.labd.sweep();
    assert.deepEqual(h.logs.filter(entry => entry.event === 'cleanup-failed'), [{ event: 'cleanup-failed', instanceId: pinned, codes: ['EACCES'] }]);
  } finally { h.cleanup(); }
});

test('the lab seccomp profile is the runner profile with the capability, identity and memfd_secret rules taken out', () => {
  const lab = JSON.parse(readFileSync(new URL('../labd/seccomp.json', import.meta.url), 'utf8'));
  const runner = JSON.parse(readFileSync(new URL('../runner/seccomp.json', import.meta.url), 'utf8'));
  assert.equal(lab.defaultAction, 'SCMP_ACT_ERRNO');
  assert.deepEqual(lab.archMap, runner.archMap);
  const runnerNames = new Set(runner.syscalls.flatMap(rule => rule.names));
  const names = new Set(lab.syscalls.flatMap(rule => rule.names));
  for (const name of names) assert.ok(runnerNames.has(name), `${name} is not in the runner profile`);
  for (const rule of lab.syscalls) assert.ok(!rule.includes?.caps, 'no rule depends on a capability: all are dropped');
  assert.ok(names.has('memfd_create'), 'runtimes may need memfd_create');
  for (const name of ['ptrace', 'process_vm_readv', 'process_vm_writev', 'mount', 'unshare', 'setns', 'bpf', 'setuid', 'setgid',
    'setresuid', 'setgroups', 'chown', 'fchownat', 'mknod', 'mknodat', 'name_to_handle_at', 'keyctl', 'add_key', 'userfaultfd', 'memfd_secret'])
    assert.ok(!lab.syscalls.some(rule => rule.action === 'SCMP_ACT_ALLOW' && !rule.args && rule.names.includes(name)), name);
});
