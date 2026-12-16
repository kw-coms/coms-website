// coms-labd (labd/labd.mjs): argument assembly, the allow-list, id checks, request framing and the janitor.
// docker is a stub everywhere: no test starts a real container.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { connect } from 'node:net';
import * as realFs from 'node:fs';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createLabd, createLabdServer, instanceDir, runArgs, LAB_UID, MAX_BODY_BYTES, MAX_SKEW_MS, MIN_AVAILABLE_BYTES,
} from '../labd/labd.mjs';

const SECRET = Buffer.alloc(32, 7);
const T0 = 1_800_000_000_000;
const ID = '0123456789abcdef';
const FLAG = 'COMS{0123456789abcdef0123456789abcdef}';
const SECCOMP = '/opt/coms-labd/seccomp.json';

function sign(body, secret = SECRET) {
  const bytes = Buffer.from(JSON.stringify(body));
  return Buffer.concat([Buffer.from(createHmac('sha256', secret).update(bytes).digest('hex') + ' '), bytes]);
}

/** A labd over temp directories with a docker stub that records every call and lists `containers`. */
function harness({ images = { sample: { tag: '1', kind: 'web' } }, containers = [], memory = 8 * 2 ** 30, probe = async () => true, now = () => T0, runFails = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'labd-'));
  const socketRoot = join(dir, 'sockets');
  const flagDir = join(dir, 'flags');
  mkdirSync(socketRoot);
  mkdirSync(flagDir);
  const imagesFile = join(dir, 'images.json');
  writeFileSync(imagesFile, JSON.stringify(images));
  const calls = [];
  const execFile = (file, args, options, callback) => {
    calls.push({ file, args, options });
    if (args[0] === 'ps') return callback(null, containers.map(c => `${c.instanceId}\t${c.labId}\t${c.expiresAt}\t${c.state}`).join('\n') + '\n', '');
    if (args[0] === 'run' && runFails) return callback(Object.assign(new Error('failed'), { code: 125 }), '', 'docker: Error response from daemon');
    if (args[0] === 'rm' && !containers.some(c => args[2] === `coms-ctflab-${c.instanceId}`)) return callback(new Error('rm'), '', 'Error: No such container: x');
    callback(null, '', '');
  };
  // chown to the lab gid needs membership of that group, which a test runner does not have.
  const fs = { ...realFs, chownSync: () => {} };
  const labd = createLabd({ secret: SECRET, imagesFile, seccompFile: SECCOMP, socketRoot, flagDir, execFile, fs, now, memAvailable: () => memory, probe, readyTimeoutMs: 300 });
  return { labd, calls, socketRoot, flagDir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

const pair = (args, flag) => args[args.indexOf(flag) + 1];

test('every docker run carries every limit, the labels and nothing else from the caller', () => {
  for (const [kind, memory] of [['web', '96m'], ['oracle', '128m'], ['network', '192m']]) {
    const args = runArgs({ labId: 'sample', instanceId: ID, image: 'coms-ctflab-sample:1', kind, expiresAt: T0, seccompFile: SECCOMP, flagFile: `/run/coms-labd-flags/${ID}`, socketDir: `/run/coms-ctflab/${ID}` });
    assert.equal(args[0], 'run');
    assert.equal(pair(args, '--network'), 'none');
    assert.ok(args.includes('--read-only'));
    assert.equal(pair(args, '--tmpfs'), '/tmp:rw,noexec,nosuid,nodev,size=16m');
    assert.equal(pair(args, '--cap-drop'), 'ALL');
    const securityOpts = args.flatMap((arg, i) => (arg === '--security-opt' ? [args[i + 1]] : []));
    assert.deepEqual(securityOpts, ['no-new-privileges:true', `seccomp=${SECCOMP}`]);
    assert.equal(pair(args, '--user'), `${LAB_UID}:${LAB_UID}`);
    assert.notEqual(LAB_UID, 0);
    assert.equal(pair(args, '--pids-limit'), '64');
    assert.equal(pair(args, '--memory'), memory);
    assert.equal(pair(args, '--memory-swap'), memory);
    assert.equal(pair(args, '--cpus'), '0.25');
    assert.equal(pair(args, '--ipc'), 'private');
    assert.equal(pair(args, '--oom-score-adj'), '1000');
    assert.equal(pair(args, '--log-driver'), 'json-file');
    assert.deepEqual(args.flatMap((arg, i) => (arg === '--log-opt' ? [args[i + 1]] : [])), ['max-size=1m', 'max-file=2']);
    assert.equal(pair(args, '--cgroup-parent'), 'coms-labs.slice');
    assert.equal(pair(args, '--pull'), 'never');
    assert.deepEqual(args.flatMap((arg, i) => (arg === '--label' ? [args[i + 1]] : [])),
      [`coms.ctflab.instance=${ID}`, 'coms.ctflab.lab=sample', `coms.ctflab.expires=${T0}`]);
    assert.deepEqual(args.flatMap((arg, i) => (arg === '--mount' ? [args[i + 1]] : [])), [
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
  const h = harness();
  try {
    assert.deepEqual(await h.labd.handle(sign({ op: 'start', ts: T0, labId: 'sample', instanceId: ID, flag: FLAG })), { ok: true });
    const run = h.calls.find(call => call.args[0] === 'run');
    assert.equal(run.file, 'docker');
    assert.equal(run.options.shell, false);
    assert.deepEqual(Object.keys(run.options.env), ['PATH'], 'docker inherits no DOCKER_* variable');
    const dir = join(h.socketRoot, ID);
    const flagFile = join(h.flagDir, ID);
    assert.deepEqual(run.args, runArgs({ labId: 'sample', instanceId: ID, image: 'coms-ctflab-sample:1', kind: 'web',
      expiresAt: T0 + 60 * 60_000, seccompFile: SECCOMP, flagFile, socketDir: dir }));
    assert.ok(!run.args.some(arg => arg.includes(FLAG) || arg.includes('COMS{')));
    assert.equal(readFileSync(flagFile, 'utf8'), FLAG);
    assert.equal(statSync(flagFile).mode & 0o777, 0o440);
    assert.equal(statSync(dir).mode & 0o777, 0o750, 'closed once the lab answered');
  } finally { h.cleanup(); }
});

test('a lab missing from the allow-list, or listed with a bad tag or kind, is refused before docker runs', async () => {
  const h = harness({ images: { sample: { tag: '1', kind: 'web' }, badtag: { tag: '1;rm', kind: 'web' }, nokind: { tag: '1' } } });
  try {
    for (const labId of ['other', 'badtag', 'nokind', 'constructor'])
      assert.deepEqual(await h.labd.handle(sign({ op: 'start', ts: T0, labId, instanceId: ID, flag: FLAG })), { ok: false, error: 'unknown-lab' }, labId);
    assert.equal(h.calls.length, 0);
  } finally { h.cleanup(); }
});

test('bad lab ids, instance ids, flags and extra fields are refused before docker runs', async () => {
  const h = harness();
  try {
    const bad = [
      { labId: 'Sample' }, { labId: '../sample' }, { labId: 's' }, { labId: 'x'.repeat(33) }, { labId: 7 },
      { instanceId: '0123456789ABCDEF' }, { instanceId: '0123456789abcde' }, { instanceId: '../../etc/passwd' }, { instanceId: `${ID}/..` }, { instanceId: null },
      { flag: 'COMS{A}' }, { flag: 'flag' }, { flag: `${FLAG}\n` },
      { image: 'alpine' }, { args: ['--privileged'] }, { memory: '8g' },
    ];
    for (const change of bad) {
      const body = { op: 'start', ts: T0, labId: 'sample', instanceId: ID, flag: FLAG, ...change };
      assert.deepEqual(await h.labd.handle(sign(body)), { ok: false, error: 'bad-request' }, JSON.stringify(change));
    }
    for (const instanceId of ['ABCDEF0123456789', '..', '0123456789abcdef0'])
      assert.deepEqual(await h.labd.handle(sign({ op: 'stop', ts: T0, instanceId })), { ok: false, error: 'bad-request' });
    for (const op of ['run', 'exec', '__proto__', 'constructor'])
      assert.deepEqual(await h.labd.handle(sign({ op, ts: T0 })), { ok: false, error: 'bad-request' });
    assert.equal(h.calls.length, 0);
  } finally { h.cleanup(); }
});

test('the socket path stays directly inside the socket root', () => {
  assert.equal(instanceDir('/run/coms-ctflab', ID), `/run/coms-ctflab/${ID}`);
  for (const id of ['..', '../x', `${ID}/../..`, '', 'abc', ID.toUpperCase(), `${ID}\u0000`]) assert.throws(() => instanceDir('/run/coms-ctflab', id));
});

test('a missing, malformed, wrong, old, future or replayed MAC is refused', async () => {
  const h = harness();
  try {
    const body = Buffer.from(JSON.stringify({ op: 'list', ts: T0 }));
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
    assert.deepEqual(await h.labd.handle(sign({ op: 'list', ts: T0 - MAX_SKEW_MS })), { ok: true, instances: [] });
  } finally { h.cleanup(); }
});

test('a body over 4 KB is refused, signed or not, through handle and through the socket', async () => {
  const h = harness();
  try {
    const big = { op: 'list', ts: T0, pad: 'x'.repeat(MAX_BODY_BYTES) };
    assert.deepEqual(await h.labd.handle(sign(big)), { ok: false, error: 'too-large' });
    const dir = mkdtempSync(join(tmpdir(), 'labd-s-'));
    const path = join(dir, 'l.sock');
    const server = createLabdServer(h.labd);
    await new Promise(resolve => server.listen(path, resolve));
    const ask = payload => new Promise((resolve, reject) => {
      const client = connect(path);
      let answer = '';
      client.on('data', chunk => { answer += chunk; });
      client.on('end', () => resolve(JSON.parse(answer)));
      client.on('error', reject);
      client.write(payload);
    });
    try {
      assert.deepEqual(await ask(Buffer.concat([sign(big), Buffer.from('\n')])), { ok: false, error: 'too-large' });
      assert.deepEqual(await ask(Buffer.alloc(MAX_BODY_BYTES + 100, 0x61)), { ok: false, error: 'too-large' }, 'no newline, still answered');
      assert.deepEqual(await ask(Buffer.concat([sign({ op: 'pressure', ts: T0 }), Buffer.from('\n')])), {
        ok: true, running: 0, starting: 0, maxRunning: 8, memAvailableBytes: 8 * 2 ** 30, minAvailableBytes: MIN_AVAILABLE_BYTES, accepting: true,
      });
    } finally {
      server.close();
      rmSync(dir, { recursive: true, force: true });
    }
    assert.equal(h.calls.filter(call => call.args[0] !== 'ps').length, 0);
  } finally { h.cleanup(); }
});

test('docker is only ever run as execFile("docker", [...]) without a shell', async () => {
  const source = readFileSync(new URL('../labd/labd.mjs', import.meta.url), 'utf8');
  assert.match(source, /import \{ execFile as nodeExecFile \} from 'node:child_process';/);
  assert.ok(!/(?<![.\w])(exec|execSync|spawn|spawnSync|fork)\s*\(/.test(source), 'only execFile runs a process');
  assert.ok(!/shell:\s*true/.test(source), 'no shell option');
  const h = harness({ containers: [{ instanceId: ID, labId: 'sample', expiresAt: T0 + 1, state: 'running' }] });
  try {
    await h.labd.handle(sign({ op: 'stop', ts: T0, instanceId: ID }));
    await h.labd.handle(sign({ op: 'list', ts: T0 + 1 }));
    await h.labd.handle(sign({ op: 'start', ts: T0 + 2, labId: 'sample', instanceId: 'fedcba9876543210', flag: FLAG }));
    assert.ok(h.calls.length >= 3);
    for (const call of h.calls) {
      assert.equal(call.file, 'docker');
      assert.ok(Array.isArray(call.args));
      assert.equal(call.options.shell, false);
    }
    assert.deepEqual(h.calls[0].args, ['rm', '--force', `coms-ctflab-${ID}`]);
  } finally { h.cleanup(); }
});

test('the cap, low memory, a failed run and a lab that never answers are refused and leave nothing behind', async () => {
  const eight = Array.from({ length: 8 }, (_, i) => ({ instanceId: `${i}`.repeat(16), labId: 'sample', expiresAt: T0 + 1, state: 'running' }));
  let h = harness({ containers: eight });
  try {
    assert.deepEqual(await h.labd.start({ labId: 'sample', instanceId: ID, flag: FLAG }).catch(e => e.code), 'busy');
  } finally { h.cleanup(); }
  h = harness({ memory: MIN_AVAILABLE_BYTES - 1 });
  try {
    assert.equal(await h.labd.start({ labId: 'sample', instanceId: ID, flag: FLAG }).catch(e => e.code), 'low-memory');
  } finally { h.cleanup(); }
  h = harness({ memory: NaN });
  try {
    assert.equal(await h.labd.start({ labId: 'sample', instanceId: ID, flag: FLAG }).catch(e => e.code), 'low-memory');
  } finally { h.cleanup(); }
  for (const options of [{ runFails: true }, { probe: async () => false, now: Date.now }]) {
    h = harness(options);
    try {
      const code = await h.labd.start({ labId: 'sample', instanceId: ID, flag: FLAG }).catch(e => e.code);
      assert.equal(code, options.runFails ? 'docker-failed' : 'not-ready');
      assert.ok(!existsSync(join(h.socketRoot, ID)));
      assert.ok(!existsSync(join(h.flagDir, ID)));
      assert.ok(h.calls.some(call => call.args[0] === 'rm' && call.args[2] === `coms-ctflab-${ID}`));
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
    mkdirSync(join(h.socketRoot, 'aaaaaaaaaaaaaaaa'));
    writeFileSync(join(h.flagDir, 'aaaaaaaaaaaaaaaa'), FLAG);
    writeFileSync(join(h.flagDir, 'not-an-instance'), 'kept');
    await h.labd.sweep();
    const removed = h.calls.filter(call => call.args[0] === 'rm').map(call => call.args[2]);
    assert.deepEqual(removed, [expired, exited, unlabelled].map(c => `coms-ctflab-${c.instanceId}`));
    assert.ok(existsSync(join(h.socketRoot, fresh.instanceId)), 'a live container keeps its socket directory');
    assert.ok(!existsSync(join(h.socketRoot, 'aaaaaaaaaaaaaaaa')));
    assert.ok(!existsSync(join(h.flagDir, 'aaaaaaaaaaaaaaaa')));
    assert.ok(existsSync(join(h.flagDir, 'not-an-instance')));
  } finally { h.cleanup(); }
  h = harness({ containers: [fresh], memory: 2 * 2 ** 30 - 1 });
  try {
    await h.labd.sweep();
    assert.deepEqual(h.calls.filter(call => call.args[0] === 'rm').map(call => call.args[2]), [`coms-ctflab-${fresh.instanceId}`]);
  } finally { h.cleanup(); }
});

test('the lab seccomp profile is the runner profile with the capability and identity rules taken out', () => {
  const lab = JSON.parse(readFileSync(new URL('../labd/seccomp.json', import.meta.url), 'utf8'));
  const runner = JSON.parse(readFileSync(new URL('../runner/seccomp.json', import.meta.url), 'utf8'));
  assert.equal(lab.defaultAction, 'SCMP_ACT_ERRNO');
  assert.deepEqual(lab.archMap, runner.archMap);
  const runnerNames = new Set(runner.syscalls.flatMap(rule => rule.names));
  const names = new Set(lab.syscalls.flatMap(rule => rule.names));
  for (const name of names) assert.ok(runnerNames.has(name), `${name} is not in the runner profile`);
  for (const rule of lab.syscalls) assert.ok(!rule.includes?.caps, 'no rule depends on a capability: all are dropped');
  for (const name of ['ptrace', 'process_vm_readv', 'process_vm_writev', 'mount', 'unshare', 'setns', 'bpf', 'setuid', 'setgid',
    'setresuid', 'setgroups', 'chown', 'fchownat', 'mknod', 'mknodat', 'name_to_handle_at', 'keyctl', 'add_key', 'userfaultfd'])
    assert.ok(!lab.syscalls.some(rule => rule.action === 'SCMP_ACT_ALLOW' && !rule.args && rule.names.includes(name)), name);
});
