#!/usr/bin/env node
// coms-labd: the only process with docker rights for the CTF live labs (docs/ctf-live-labs.md sections 1, 2 and 6).
// The backend asks it to start, stop and list lab containers over a 0660 unix socket. A request is one line,
// "<hex HMAC-SHA256(secret, body)> <body>\n", where body is a JSON object with "op" and "ts" (ms since the epoch);
// the answer is one JSON line. Nothing a caller sends becomes a docker option: the ids and the flag must match fixed
// patterns, the image comes from the allow-list file, and every limit below is a constant.

import { createConnection, createServer } from 'node:net';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { execFile as nodeExecFile } from 'node:child_process';
import * as nodeFs from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** The catalogue's lab id pattern (CtfLabCatalog.ID). */
export const LAB_ID = /^[a-z][a-z0-9-]{1,31}$/;
/** What the backend makes and nginx captures from /ctf-lab/i/<id>/. */
export const INSTANCE_ID = /^[0-9a-f]{16}$/;
const FLAG = /^COMS\{[a-z0-9_]{3,80}\}$/;
const TAG = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/;
const MAC = /^[0-9a-f]{64}$/;
/** Paths that go into a --mount value: absolute, and no comma or '=' that could start another mount option. */
const SAFE_PATH = /^\/[A-Za-z0-9/_.-]+$/;
export const MAX_BODY_BYTES = 4096;
/** The MAC, a space and the body; a longer line is refused before anything is parsed. */
export const MAX_LINE_BYTES = 64 + 1 + MAX_BODY_BYTES;
export const MAX_SKEW_MS = 30_000;
/** Every lab process runs as this uid and gid (distroless "nonroot"); the host group coms-ctflab has this gid. */
export const LAB_UID = 65532;
/** The absolute lifetime (section 2). The backend ends instances earlier; this label is the safety net. */
export const LIFETIME_MS = 60 * 60_000;
/** Section 2's limits per kind of lab. */
const MEMORY = { web: '96m', oracle: '128m', network: '192m' };
/** Section 6: refuse new starts below 3 GB of MemAvailable, stop every lab below 2 GB. */
export const MIN_AVAILABLE_BYTES = 3 * 2 ** 30;
export const STOP_ALL_BELOW_BYTES = 2 * 2 ** 30;
const READY_TIMEOUT_MS = 15_000;
const LABEL = 'coms.ctflab';
/** docker gets this environment and nothing inherited, so no DOCKER_* variable can change what it does. */
const DOCKER_ENV = Object.freeze({ PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin' });
const OPS = { start: ['flag', 'instanceId', 'labId'], stop: ['instanceId'], list: [], pressure: [] };

class Refused extends Error {
  constructor(code) { super(code); this.code = code; }
}

export const containerName = instanceId => `coms-ctflab-${instanceId}`;

/**
 * The per-instance directory nginx reaches the lab's socket through: <root>/<16 hex>/lab.sock (section 1). Only an id
 * that matches INSTANCE_ID gets here, and the result must sit directly in the root, so no id can name another path.
 */
export function instanceDir(root, instanceId) {
  if (typeof instanceId !== 'string' || !INSTANCE_ID.test(instanceId)) throw new Refused('bad-request');
  const dir = join(root, instanceId);
  if (dirname(dir) !== root) throw new Refused('bad-request');
  return dir;
}

/** The whole `docker run` argument list. Every limit is here on every call; only checked ids and paths vary. */
export function runArgs({ labId, instanceId, image, kind, expiresAt, seccompFile, flagFile, socketDir }) {
  const memory = Object.hasOwn(MEMORY, kind) ? MEMORY[kind] : null;
  if (!memory || !LAB_ID.test(labId) || !INSTANCE_ID.test(instanceId) || !Number.isSafeInteger(expiresAt)
      || ![seccompFile, flagFile, socketDir].every(path => SAFE_PATH.test(path))) throw new Refused('bad-request');
  return [
    'run', '--detach', '--rm', '--pull', 'never', '--name', containerName(instanceId),
    '--network', 'none',
    '--read-only',
    '--tmpfs', '/tmp:rw,noexec,nosuid,nodev,size=16m',
    '--cap-drop', 'ALL',
    '--security-opt', 'no-new-privileges:true',
    '--security-opt', `seccomp=${seccompFile}`,
    '--user', `${LAB_UID}:${LAB_UID}`,
    '--pids-limit', '64',
    '--memory', memory, '--memory-swap', memory,
    '--cpus', '0.25',
    '--ipc', 'private',
    '--oom-score-adj', '1000',
    '--log-driver', 'json-file', '--log-opt', 'max-size=1m', '--log-opt', 'max-file=2',
    '--cgroup-parent', 'coms-labs.slice',
    '--label', `${LABEL}.instance=${instanceId}`,
    '--label', `${LABEL}.lab=${labId}`,
    '--label', `${LABEL}.expires=${expiresAt}`,
    '--mount', `type=bind,source=${flagFile},target=/run/flag,readonly`,
    '--mount', `type=bind,source=${socketDir},target=/run/lab`,
    image,
  ];
}

/** MemAvailable in bytes, or NaN when it cannot be read (then nothing is started). */
export function readMemAvailable(fs = nodeFs) {
  try {
    const match = /^MemAvailable:\s+(\d+) kB$/m.exec(fs.readFileSync('/proc/meminfo', 'utf8'));
    return match ? Number(match[1]) * 1024 : NaN;
  } catch {
    return NaN;
  }
}

/** True once something listens on the socket and answers a request with at least one byte. */
export function answers(socketPath, timeoutMs = 1000) {
  return new Promise(resolve => {
    const connection = createConnection(socketPath);
    const done = ok => { connection.destroy(); resolve(ok); };
    connection.setTimeout(timeoutMs, () => done(false));
    connection.once('connect', () => connection.write('GET / HTTP/1.0\r\nHost: lab\r\n\r\n'));
    connection.once('data', () => done(true));
    connection.once('end', () => done(false));
    connection.once('error', () => done(false));
  });
}

export function createLabd({
  secret, imagesFile, seccompFile, socketRoot = '/run/coms-ctflab', flagDir = '/run/coms-labd-flags', maxRunning = 8,
  execFile = nodeExecFile, fs = nodeFs, now = Date.now, memAvailable = () => readMemAvailable(fs), probe = answers,
  readyTimeoutMs = READY_TIMEOUT_MS, log = () => {},
}) {
  if (!Buffer.isBuffer(secret) || secret.length < 32) throw new Error('the labd secret must be at least 32 bytes');
  for (const path of [seccompFile, socketRoot, flagDir])
    if (typeof path !== 'string' || !SAFE_PATH.test(path) || normalize(path) !== path) throw new Error(`unsafe path: ${path}`);
  /** MACs seen in the last two skew windows: a request is answered once even if it is sent again in time. */
  const seen = new Map();
  /** Instances between their first file and the end of their start: the janitor leaves their files alone. */
  const starting = new Set();

  const docker = args => new Promise((resolve, reject) => {
    execFile('docker', args, { shell: false, env: DOCKER_ENV, timeout: 60_000, maxBuffer: 1 << 20 }, (error, stdout, stderr) => {
      if (error) reject(Object.assign(error, { stderr: String(stderr ?? '') }));
      else resolve(String(stdout ?? ''));
    });
  });

  /** The allow-list file: { "<labId>": { "tag": "<image tag>", "kind": "web" | "oracle" | "network" } }. */
  function allowed(labId) {
    let images;
    try { images = JSON.parse(fs.readFileSync(imagesFile, 'utf8')); } catch { throw new Refused('unknown-lab'); }
    const entry = images && typeof images === 'object' && Object.hasOwn(images, labId) ? images[labId] : null;
    if (!entry || typeof entry.tag !== 'string' || !TAG.test(entry.tag) || !Object.hasOwn(MEMORY, entry.kind)) throw new Refused('unknown-lab');
    return { image: `coms-ctflab-${labId}:${entry.tag}`, kind: entry.kind };
  }

  function removeFiles(instanceId) {
    for (const path of [instanceDir(socketRoot, instanceId), join(flagDir, instanceId)]) {
      try { fs.rmSync(path, { recursive: true, force: true }); }
      catch (error) { log({ event: 'cleanup-failed', instanceId, code: error.code }); }
    }
  }

  async function listInstances() {
    let out;
    try {
      out = await docker(['ps', '--all', '--no-trunc', '--filter', `label=${LABEL}.instance`, '--format',
        `{{.Label "${LABEL}.instance"}}\t{{.Label "${LABEL}.lab"}}\t{{.Label "${LABEL}.expires"}}\t{{.State}}`]);
    } catch (error) {
      log({ event: 'docker-failed', op: 'ps', stderr: error.stderr.slice(0, 300) });
      throw new Refused('docker-failed');
    }
    return out.split('\n').map(line => line.split('\t')).filter(([id]) => INSTANCE_ID.test(id))
      .map(([instanceId, labId, expires, state]) => ({ instanceId, labId, expiresAt: Number(expires), state }));
  }

  async function stop({ instanceId }) {
    instanceDir(socketRoot, instanceId); // refuses a malformed id
    try {
      await docker(['rm', '--force', containerName(instanceId)]);
    } catch (error) {
      if (!/no such container/i.test(error.stderr)) {
        log({ event: 'docker-failed', op: 'rm', instanceId, stderr: error.stderr.slice(0, 300) });
        throw new Refused('docker-failed');
      }
    }
    removeFiles(instanceId);
    log({ event: 'stopped', instanceId });
    return {};
  }

  async function start({ labId, instanceId, flag }) {
    if (typeof labId !== 'string' || !LAB_ID.test(labId) || typeof flag !== 'string' || !FLAG.test(flag)) throw new Refused('bad-request');
    const dir = instanceDir(socketRoot, instanceId);
    const { image, kind } = allowed(labId);
    const running = (await listInstances()).length;
    // No await from here to starting.add: two starts cannot both take the last place.
    if (starting.has(instanceId)) throw new Refused('exists');
    if (running + starting.size >= maxRunning) throw new Refused('busy');
    if (!(memAvailable() >= MIN_AVAILABLE_BYTES)) throw new Refused('low-memory');
    starting.add(instanceId);
    try {
      try { fs.mkdirSync(dir, { mode: 0o700 }); } catch (error) { throw new Refused(error.code === 'EEXIST' ? 'exists' : 'setup-failed'); }
      const flagFile = join(flagDir, instanceId);
      try {
        // The lab's group may create its socket here until it answers; then the directory is closed (0750 below).
        fs.chownSync(dir, -1, LAB_UID);
        fs.chmodSync(dir, 0o770);
        // Host /run is tmpfs: the flag never touches a disk, an image layer, the environment or a command line.
        fs.writeFileSync(flagFile, flag, { mode: 0o400, flag: 'wx' });
        fs.chownSync(flagFile, -1, LAB_UID);
        fs.chmodSync(flagFile, 0o440);
        await docker(runArgs({ labId, instanceId, image, kind, expiresAt: now() + LIFETIME_MS, seccompFile, flagFile, socketDir: dir }));
      } catch (error) {
        log({ event: 'start-failed', instanceId, labId, code: error.code, stderr: String(error.stderr ?? '').slice(0, 300) });
        await docker(['rm', '--force', containerName(instanceId)]).catch(() => {});
        removeFiles(instanceId);
        throw new Refused('docker-failed');
      }
      const socket = join(dir, 'lab.sock');
      const deadline = now() + readyTimeoutMs;
      while (!(await probe(socket))) {
        if (now() >= deadline) {
          log({ event: 'not-ready', instanceId, labId });
          await stop({ instanceId }).catch(() => {});
          throw new Refused('not-ready');
        }
        await new Promise(resolve => setTimeout(resolve, 200));
      }
      // Nothing more may be created next to the socket: a lab cannot fill host /run through this directory.
      fs.chmodSync(dir, 0o750);
      log({ event: 'started', instanceId, labId });
      return {};
    } finally {
      starting.delete(instanceId);
    }
  }

  async function pressure() {
    const running = (await listInstances()).length;
    const available = memAvailable();
    return {
      running, starting: starting.size, maxRunning, memAvailableBytes: Number.isFinite(available) ? available : null,
      minAvailableBytes: MIN_AVAILABLE_BYTES, accepting: running + starting.size < maxRunning && available >= MIN_AVAILABLE_BYTES,
    };
  }

  /**
   * The janitor (every minute, and once at startup to reconcile): stops containers past their expiry label or not
   * running, every lab when memory is below STOP_ALL_BELOW_BYTES, and removes files whose container is gone.
   */
  async function sweep() {
    const lowMemory = !(memAvailable() >= STOP_ALL_BELOW_BYTES);
    for (const instance of await listInstances()) {
      if (starting.has(instance.instanceId)) continue;
      if (lowMemory || instance.state !== 'running' || !(instance.expiresAt > now()))
        await stop(instance).catch(() => {});
    }
    // Listed again with no await before the removal below: a start that finished in between is in this list, and
    // one still running is in `starting`.
    const live = new Set((await listInstances()).map(instance => instance.instanceId));
    for (const root of [socketRoot, flagDir]) {
      for (const name of fs.readdirSync(root)) if (INSTANCE_ID.test(name) && !live.has(name) && !starting.has(name)) removeFiles(name);
    }
  }

  /** Startup: the socket root is traversable by the lab group (nginx joins it, PR 6); flags are labd's alone. */
  function prepare() {
    fs.mkdirSync(socketRoot, { recursive: true });
    fs.chownSync(socketRoot, -1, LAB_UID);
    fs.chmodSync(socketRoot, 0o750);
    fs.mkdirSync(flagDir, { recursive: true });
    fs.chmodSync(flagDir, 0o700);
  }

  const handlers = {
    start, stop, pressure,
    list: async () => ({ instances: await listInstances() }),
  };

  /** One request line (without its newline) to one answer. Refusals carry a code only, never a detail. */
  async function handle(line) {
    try {
      if (line.length > MAX_LINE_BYTES) throw new Refused('too-large');
      const space = line.indexOf(0x20);
      const mac = space < 0 ? '' : line.subarray(0, space).toString('latin1');
      const body = line.subarray(space + 1);
      if (space < 0 || !MAC.test(mac)) throw new Refused('bad-mac');
      if (body.length > MAX_BODY_BYTES) throw new Refused('too-large');
      if (!timingSafeEqual(Buffer.from(mac, 'hex'), createHmac('sha256', secret).update(body).digest())) throw new Refused('bad-mac');
      let request;
      try { request = JSON.parse(body.toString('utf8')); } catch { throw new Refused('bad-request'); }
      if (!request || typeof request !== 'object' || Array.isArray(request)) throw new Refused('bad-request');
      const at = now();
      if (!Number.isSafeInteger(request.ts) || Math.abs(at - request.ts) > MAX_SKEW_MS) throw new Refused('stale');
      for (const [old, ts] of seen) if (at - ts > 2 * MAX_SKEW_MS) seen.delete(old);
      if (seen.has(mac)) throw new Refused('replayed');
      seen.set(mac, at);
      const args = Object.keys(request).filter(key => key !== 'op' && key !== 'ts').sort().join();
      if (typeof request.op !== 'string' || !Object.hasOwn(OPS, request.op) || args !== OPS[request.op].join()) throw new Refused('bad-request');
      return { ok: true, ...(await handlers[request.op](request)) };
    } catch (error) {
      if (error instanceof Refused) return { ok: false, error: error.code };
      log({ event: 'error', name: error?.name, code: error?.code });
      return { ok: false, error: 'internal' };
    }
  }

  return { handle, sweep, prepare, start, stop, pressure, list: listInstances };
}

/** One request per connection: read a line, answer it, close. */
export function createLabdServer(labd) {
  return createServer(socket => {
    let buffered = Buffer.alloc(0);
    let taken = false;
    socket.setTimeout(5000, () => socket.destroy());
    socket.on('error', () => {});
    socket.on('data', chunk => {
      if (taken) return;
      buffered = Buffer.concat([buffered, chunk]);
      const end = buffered.indexOf(0x0a);
      if (end < 0 && buffered.length <= MAX_LINE_BYTES) return;
      taken = true;
      socket.setTimeout(0); // a start waits for the lab's socket, up to READY_TIMEOUT_MS
      const line = end < 0 ? buffered : buffered.subarray(0, end);
      labd.handle(line).then(answer => socket.end(`${JSON.stringify(answer)}\n`));
    });
  });
}

function positiveInt(value, fallback) {
  if (value === undefined || value === '') return fallback;
  if (!/^[1-9]\d{0,3}$/.test(value)) throw new Error(`not a positive integer: ${value}`);
  return Number(value);
}

async function main() {
  const env = process.env;
  const log = entry => console.log(JSON.stringify(entry));
  // systemd LoadCredential= puts the secret in $CREDENTIALS_DIRECTORY (deploy/coms-labd.service).
  const secretFile = env.LABD_SECRET_FILE || (env.CREDENTIALS_DIRECTORY ? join(env.CREDENTIALS_DIRECTORY, 'labd-secret') : null);
  if (!secretFile) throw new Error('LABD_SECRET_FILE is not set');
  const labd = createLabd({
    secret: nodeFs.readFileSync(secretFile),
    imagesFile: env.LABD_IMAGES_FILE || '/etc/coms-labd/images.json',
    seccompFile: fileURLToPath(new URL('./seccomp.json', import.meta.url)),
    maxRunning: positiveInt(env.LABD_MAX_RUNNING, 8),
    log,
  });
  labd.prepare();
  await labd.sweep().catch(error => log({ event: 'reconcile-failed', code: error.code }));
  const socketPath = env.LABD_SOCKET || '/run/coms-labd/labd.sock';
  try { if (nodeFs.lstatSync(socketPath).isSocket()) nodeFs.unlinkSync(socketPath); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const server = createLabdServer(labd);
  const oldMask = process.umask(0o117);
  try { await new Promise((resolve, reject) => { server.once('error', reject); server.listen(socketPath, resolve); }); }
  finally { process.umask(oldMask); }
  nodeFs.chmodSync(socketPath, 0o660);
  log({ event: 'listening', socket: socketPath });
  let sweeping = false;
  const sweepOnce = () => {
    if (sweeping) return;
    sweeping = true;
    labd.sweep().catch(error => log({ event: 'sweep-failed', code: error.code })).finally(() => { sweeping = false; });
  };
  setInterval(sweepOnce, 60_000);
  setInterval(() => { if (!(readMemAvailable() >= STOP_ALL_BELOW_BYTES)) sweepOnce(); }, 10_000);
  // Containers are left running on shutdown: the next start reconciles them by their labels.
  const shutdown = () => { server.close(); setTimeout(() => process.exit(0), 1000).unref(); };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exit(1); });
}
