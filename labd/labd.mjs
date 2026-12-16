#!/usr/bin/env node
// coms-labd: the only process with docker rights for the CTF live labs (docs/ctf-live-labs.md sections 1, 2 and 6).
// The backend asks it to start, stop and list lab containers over a 0660 unix socket. A request is one line,
// "<hex HMAC-SHA256(secret, body)> <body>\n", where body is a JSON object with "op", "ts" (ms since the epoch) and
// "nonce" (32 random hex, so two identical requests in the same millisecond still differ); the answer is one JSON
// line. Nothing a caller sends becomes a docker option: the ids and the flag must match fixed patterns, the image comes
// from the allow-list file, and every limit below is a constant.

import { createConnection, createServer } from 'node:net';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { execFile as nodeExecFile } from 'node:child_process';
import * as nodeFs from 'node:fs';
import { dirname, join, normalize, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** The catalogue's lab id pattern (CtfLabCatalog.ID). */
export const LAB_ID = /^[a-z][a-z0-9-]{1,31}$/;
/** What the backend makes and nginx captures from /ctf-lab/i/<id>/. */
export const INSTANCE_ID = /^[0-9a-f]{16}$/;
const FLAG = /^COMS\{[a-z0-9_]{3,80}\}$/;
const TAG = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/;
const MAC = /^[0-9a-f]{64}$/;
const NONCE = /^[0-9a-f]{32}$/;
/** Paths that go into a --mount value: absolute, and no comma or '=' that could start another mount option. */
const SAFE_PATH = /^\/[A-Za-z0-9/_.-]+$/;
export const MAX_BODY_BYTES = 4096;
/** The MAC, a space and the body; a longer line is refused before anything is parsed. */
export const MAX_LINE_BYTES = 64 + 1 + MAX_BODY_BYTES;
export const MAX_SKEW_MS = 30_000;
/** MACs kept for the replay check. When this many are younger than two skew windows, new requests get 'busy'. */
const MAX_SEEN = 4096;
/** Every lab process runs as this uid and gid (distroless "nonroot"); the host group coms-ctflab has this gid. */
export const LAB_UID = 65532;
/** The absolute lifetime (section 2). The backend ends instances earlier; this label is the safety net. */
export const LIFETIME_MS = 60 * 60_000;
/** Section 2's limits per kind of lab. */
const MEMORY = { web: '96m', oracle: '128m', network: '192m' };
/** Section 6: refuse new starts below 3 GB of MemAvailable, stop every lab below 2 GB. */
export const MIN_AVAILABLE_BYTES = 3 * 2 ** 30;
export const STOP_ALL_BELOW_BYTES = 2 * 2 ** 30;
/**
 * A start answers within START_BUDGET_MS + CLEANUP_TIMEOUT_MS = 40 s. The wait for admission, the image check,
 * `docker ps`, `docker run` and the wait for the lab all come out of the budget; a failed start's `docker rm` gets 5 s
 * more. The backend gives up after 45 s (LabdClient.START_TIMEOUT): keep the two in step.
 */
export const START_BUDGET_MS = 35_000;
const CLEANUP_TIMEOUT_MS = 5_000;
/** One docker call, at most. */
const DOCKER_TIMEOUT_MS = 15_000;
/** From `docker run` returning to the lab's socket answering. */
const READY_TIMEOUT_MS = 10_000;
/** Docker processes at once; the rest wait for a slot. */
const MAX_DOCKER = 4;
/** A start this recent still counts toward the cap if `docker ps` missed it. */
const RECENT_MS = 60_000;
/**
 * Section 1: /run/coms-ctflab is its own small tmpfs (deploy/run-coms\x2dctflab.mount), so a lab that pins files in its
 * directory cannot fill host /run. New starts stop once it is half used, by bytes or by inodes.
 */
export const MAX_SOCKET_ROOT_USE = 0.5;
export const MAX_CONNECTIONS = 32;
const LABEL = 'coms.ctflab';
const NAME_PREFIX = 'coms-ctflab-';
/** docker gets this environment and nothing inherited, so no DOCKER_* variable can change what it does. */
const DOCKER_ENV = Object.freeze({ PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin' });
/** Every request carries these; each op takes exactly the fields listed for it on top. */
const ENVELOPE = ['op', 'ts', 'nonce'];
const OPS = { start: ['flag', 'instanceId', 'labId'], stop: ['instanceId'], list: [], pressure: [] };

class Refused extends Error {
  constructor(code) { super(code); this.code = code; }
}

export const containerName = instanceId => `${NAME_PREFIX}${instanceId}`;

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

/** An environment-given path, resolved, that must lie under `root`; anything else stops labd from starting. */
export function confined(value, root) {
  const path = resolve(value);
  if (!path.startsWith(`${root}/`)) throw new Error(`${value} is not under ${root}`);
  return path;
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
    '--shm-size', '1m',
    '--ulimit', 'nofile=1024:1024', '--ulimit', 'core=0:0', '--ulimit', 'memlock=65536:65536',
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
  readyTimeoutMs = READY_TIMEOUT_MS, startBudgetMs = START_BUDGET_MS, maxSeen = MAX_SEEN, log = () => {},
}) {
  if (!Buffer.isBuffer(secret) || secret.length < 32) throw new Error('the labd secret must be at least 32 bytes');
  for (const path of [seccompFile, socketRoot, flagDir])
    if (typeof path !== 'string' || !SAFE_PATH.test(path) || normalize(path) !== path) throw new Error(`unsafe path: ${path}`);
  /** MACs seen in the last two skew windows, oldest first: a request is answered once even if it is sent again in time. */
  const seen = new Map();
  /**
   * Starts in flight, from their request to their answer: { controller, admitted }. Admitted ones hold a place under
   * the cap and own their files; stop() cancels one by aborting its controller.
   */
  const starting = new Map();
  /** Successful starts: instance id to when they answered. The janitor forgets them after RECENT_MS. */
  const recent = new Map();
  /** Instances whose files could not all be removed (a lab can leave a directory labd cannot enter): logged once each. */
  const unremovable = new Set();
  /** Admission runs one start at a time (see admit). */
  let admission = Promise.resolve();
  let dockerSlots = MAX_DOCKER;
  const dockerQueue = [];

  /** The refusal for a wait that `signal` cut short: a stop's ('cancelled') or the deadline's ('busy'). */
  const cutShort = signal => (signal.reason instanceof Refused ? signal.reason : new Refused('busy'));

  /** `promise`, or the refusal as soon as `signal` aborts. */
  const within = (promise, signal) => new Promise((resolve, reject) => {
    const leave = () => reject(cutShort(signal));
    if (signal.aborted) return leave();
    signal.addEventListener('abort', leave, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', leave));
  });

  /**
   * One docker process. At most MAX_DOCKER run at once; a finishing call hands its slot to the next waiter. A waiter
   * whose `signal` aborts leaves the queue and spawns nothing.
   */
  async function docker(args, timeoutMs = DOCKER_TIMEOUT_MS, deadline = Infinity, signal) {
    if (signal?.aborted) throw cutShort(signal);
    if (dockerSlots > 0) dockerSlots--;
    else {
      await new Promise((resolve, reject) => {
        const leave = () => { dockerQueue.splice(dockerQueue.indexOf(take), 1); reject(cutShort(signal)); };
        const take = () => { signal?.removeEventListener('abort', leave); resolve(); };
        dockerQueue.push(take);
        signal?.addEventListener('abort', leave, { once: true });
      });
    }
    try {
      const timeout = Math.min(timeoutMs, deadline - now());
      if (!(timeout > 0)) throw Object.assign(new Error('out of time'), { stderr: 'out of time before docker ran' });
      return await new Promise((resolve, reject) => {
        execFile('docker', args, { shell: false, env: DOCKER_ENV, timeout, maxBuffer: 1 << 20 }, (error, stdout, stderr) => {
          if (error) reject(Object.assign(error, { stderr: String(stderr ?? '') }));
          else resolve(String(stdout ?? ''));
        });
      });
    } finally {
      const next = dockerQueue.shift();
      if (next) next();
      else dockerSlots++;
    }
  }

  /**
   * The allow-list file: { "<labId>": { "tag": "<image tag>", "kind": "web" | "oracle" | "network" } }. The image must
   * declare no VOLUME: docker would back one with a writable host directory, past --read-only and the tmpfs cap.
   */
  async function allowed(labId, deadline, signal) {
    let images;
    try { images = JSON.parse(fs.readFileSync(imagesFile, 'utf8')); } catch { throw new Refused('unknown-lab'); }
    const entry = images && typeof images === 'object' && Object.hasOwn(images, labId) ? images[labId] : null;
    if (!entry || typeof entry.tag !== 'string' || !TAG.test(entry.tag) || !Object.hasOwn(MEMORY, entry.kind)) throw new Refused('unknown-lab');
    const image = `${NAME_PREFIX}${labId}:${entry.tag}`;
    let volumes;
    try {
      volumes = (await docker(['image', 'inspect', '--format', '{{json .Config.Volumes}}', image], DOCKER_TIMEOUT_MS, deadline, signal)).trim();
    } catch (error) {
      if (error instanceof Refused) throw error;
      log({ event: 'docker-failed', op: 'inspect', labId, stderr: error.stderr.slice(0, 300) });
      throw new Refused('unknown-lab');
    }
    if (volumes !== 'null') {
      log({ event: 'image-declares-volumes', labId });
      throw new Refused('bad-image');
    }
    return { image, kind: entry.kind };
  }

  function removeFiles(instanceId) {
    const failed = [];
    for (const path of [instanceDir(socketRoot, instanceId), join(flagDir, instanceId)]) {
      try { fs.rmSync(path, { recursive: true, force: true }); }
      catch (error) { failed.push(error.code); }
    }
    if (failed.length === 0) unremovable.delete(instanceId);
    else if (!unremovable.has(instanceId)) {
      // The janitor retries every minute; one line is enough. Root removes such a directory by hand (README).
      unremovable.add(instanceId);
      log({ event: 'cleanup-failed', instanceId, codes: failed });
    }
  }

  /** Our containers: named coms-ctflab-<id> and labelled with that same id. Anything else on the host is left alone. */
  async function listInstances(deadline, signal) {
    let out;
    try {
      out = await docker(['ps', '--all', '--no-trunc', '--filter', `name=^/${NAME_PREFIX}`, '--filter', `label=${LABEL}.instance`,
        '--format', `{{.Names}}\t{{.Label "${LABEL}.instance"}}\t{{.Label "${LABEL}.lab"}}\t{{.Label "${LABEL}.expires"}}\t{{.State}}`],
      DOCKER_TIMEOUT_MS, deadline, signal);
    } catch (error) {
      if (error instanceof Refused) throw error;
      log({ event: 'docker-failed', op: 'ps', stderr: error.stderr.slice(0, 300) });
      throw new Refused('docker-failed');
    }
    return out.split('\n').map(line => line.split('\t')).filter(([name, id]) => INSTANCE_ID.test(id) && name === containerName(id))
      .map(([, instanceId, labId, expires, state]) => ({ instanceId, labId, expiresAt: Number(expires), state }));
  }

  /** Distinct instances that hold a place: listed by docker, admitted and in flight, or started in the last minute. */
  function placesTaken(listed) {
    const admitted = [...starting].filter(([, job]) => job.admitted).map(([id]) => id);
    const lately = [...recent].filter(([, at]) => now() - at < RECENT_MS).map(([id]) => id);
    return new Set([...listed.map(instance => instance.instanceId), ...admitted, ...lately]);
  }

  /** How full the lab socket mount is, from 0 to 1, by bytes or by inodes, whichever is fuller; NaN when unknown. */
  function socketRootUse() {
    try {
      const { blocks, bfree, files, ffree } = fs.statfsSync(socketRoot);
      return Math.max(blocks > 0 ? 1 - bfree / blocks : NaN, files > 0 ? 1 - ffree / files : 0);
    } catch {
      return NaN;
    }
  }

  /**
   * One admission at a time: `docker ps`, the count and taking the place happen with no other admission in between.
   * A start that finishes meanwhile is still counted through `recent`, even when this `docker ps` ran before its
   * container existed.
   */
  function admit(instanceId, job, deadline, signal) {
    const turn = admission.then(async () => {
      if (signal.aborted) throw cutShort(signal); // gave up while waiting its turn: no docker ps
      const taken = placesTaken(await listInstances(deadline, signal));
      if (signal.aborted) throw cutShort(signal);
      if (taken.has(instanceId)) throw new Refused('exists');
      if (taken.size >= maxRunning) throw new Refused('busy');
      if (!(memAvailable() >= MIN_AVAILABLE_BYTES)) throw new Refused('low-memory');
      const use = socketRootUse();
      if (!(use <= MAX_SOCKET_ROOT_USE)) {
        log({ event: 'socket-root-full', use });
        throw new Refused('busy');
      }
      job.admitted = true;
    });
    admission = turn.catch(() => {});
    return within(turn, signal);
  }

  /**
   * Closes an instance directory to the lab first, then trusts it only if it holds exactly one entry, lab.sock, and
   * that entry is a socket (not a link to another lab's) owned by the lab uid. Once closed, the lab cannot add, swap or
   * remove entries, so what is checked here is what nginx and the probe will reach.
   */
  function closeSocketDir(dir) {
    fs.chmodSync(dir, 0o750);
    const socket = join(dir, 'lab.sock');
    const stat = fs.lstatSync(socket);
    const names = fs.readdirSync(dir);
    if (!stat.isSocket() || stat.uid !== LAB_UID || names.length !== 1 || names[0] !== 'lab.sock') throw new Refused('not-ready');
    return socket;
  }

  function socketDirHolds(instanceId) {
    try {
      closeSocketDir(instanceDir(socketRoot, instanceId));
      return true;
    } catch (error) {
      log({ event: 'socket-dir-refused', instanceId, code: error.code });
      return false;
    }
  }

  /** Waits for the lab's socket, closes and checks the directory, and only then waits for the socket to answer. */
  async function ready(dir, job, deadline) {
    const socket = join(dir, 'lab.sock');
    const until = Math.min(deadline, now() + readyTimeoutMs);
    const cancelled = () => job.controller.signal.aborted;
    const pause = async () => {
      if (now() >= until) throw new Refused('not-ready');
      await new Promise(resolve => setTimeout(resolve, 200));
      if (cancelled()) throw new Refused('cancelled');
    };
    const present = () => { try { fs.lstatSync(socket); return true; } catch { return false; } };
    while (!present()) await pause();
    closeSocketDir(dir);
    while (!(await probe(socket, Math.max(1, Math.min(1000, until - now()))))) await pause();
    if (cancelled()) throw new Refused('cancelled');
  }

  async function stop({ instanceId }) {
    instanceDir(socketRoot, instanceId); // refuses a malformed id
    // That start stops waiting at once, and removes the container if `docker run` creates it after this.
    starting.get(instanceId)?.controller.abort(new Refused('cancelled'));
    recent.delete(instanceId);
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
    if (starting.has(instanceId)) throw new Refused('exists');
    const job = { controller: new AbortController(), admitted: false };
    starting.set(instanceId, job);
    const deadline = now() + startBudgetMs;
    // Every wait (a docker slot, admission) ends at the deadline or at a stop, before anything more is spawned.
    const signal = AbortSignal.any([job.controller.signal, AbortSignal.timeout(startBudgetMs)]);
    try {
      const { image, kind } = await allowed(labId, deadline, signal);
      await admit(instanceId, job, deadline, signal);
      try { fs.mkdirSync(dir, { mode: 0o700 }); } catch (error) { throw new Refused(error.code === 'EEXIST' ? 'exists' : 'setup-failed'); }
      try {
        const flagFile = join(flagDir, instanceId);
        // The lab's group may create its socket here until the directory is closed (closeSocketDir).
        fs.chownSync(dir, -1, LAB_UID);
        fs.chmodSync(dir, 0o770);
        // Host /run is tmpfs: the flag never touches a disk, an image layer, the environment or a command line.
        fs.writeFileSync(flagFile, flag, { mode: 0o400, flag: 'wx' });
        fs.chownSync(flagFile, -1, LAB_UID);
        fs.chmodSync(flagFile, 0o440);
        await docker(runArgs({ labId, instanceId, image, kind, expiresAt: now() + LIFETIME_MS, seccompFile, flagFile, socketDir: dir }),
          DOCKER_TIMEOUT_MS, deadline, signal);
        if (job.controller.signal.aborted) throw new Refused('cancelled');
        await ready(dir, job, deadline);
      } catch (error) {
        log({ event: 'start-failed', instanceId, labId, code: error.code, stderr: String(error.stderr ?? '').slice(0, 300) });
        await docker(['rm', '--force', containerName(instanceId)], CLEANUP_TIMEOUT_MS, now() + CLEANUP_TIMEOUT_MS,
          AbortSignal.timeout(CLEANUP_TIMEOUT_MS)).catch(() => {});
        removeFiles(instanceId);
        throw error instanceof Refused ? error : new Refused('docker-failed');
      }
      recent.set(instanceId, now());
      log({ event: 'started', instanceId, labId });
      return {};
    } finally {
      starting.delete(instanceId);
    }
  }

  async function pressure() {
    const listed = await listInstances();
    const taken = placesTaken(listed).size;
    const available = memAvailable();
    const use = socketRootUse();
    return {
      running: listed.length, starting: [...starting.values()].filter(job => job.admitted).length, maxRunning,
      memAvailableBytes: Number.isFinite(available) ? available : null, minAvailableBytes: MIN_AVAILABLE_BYTES,
      socketRootUse: Number.isFinite(use) ? use : null,
      accepting: taken < maxRunning && available >= MIN_AVAILABLE_BYTES && use <= MAX_SOCKET_ROOT_USE,
    };
  }

  /**
   * The janitor (every minute, and once at startup to reconcile): stops containers past their expiry label, not
   * running, or whose socket directory fails closeSocketDir; every lab when memory is below STOP_ALL_BELOW_BYTES; and
   * removes files whose container is gone. Files of a start in flight, or of one that ended after `docker ps` began,
   * are left alone, however long the stops take.
   */
  async function sweep() {
    const lowMemory = !(memAvailable() >= STOP_ALL_BELOW_BYTES);
    for (const [id, at] of recent) if (!(now() - at < RECENT_MS)) recent.delete(id);
    const psStartedAt = now();
    const listed = await listInstances();
    for (const instance of listed) {
      const id = instance.instanceId;
      if (starting.has(id)) continue;
      // docker ps may have caught a container half-made ("created") whose start has finished since.
      const dead = instance.state !== 'running' && !recent.has(id);
      if (lowMemory || dead || !(instance.expiresAt > now()) || !socketDirHolds(id)) await stop(instance).catch(() => {});
    }
    // A start that ended after this docker ps began may be missing from it; one that ended before is in it.
    const late = [...recent].filter(([, at]) => at >= psStartedAt).map(([id]) => id);
    const live = new Set([...listed.map(instance => instance.instanceId), ...late]);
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
      if (typeof request.nonce !== 'string' || !NONCE.test(request.nonce)) throw new Refused('bad-request');
      for (const [old, when] of seen) {
        if (at - when <= 2 * MAX_SKEW_MS) break;
        seen.delete(old);
      }
      if (seen.has(mac)) throw new Refused('replayed');
      if (seen.size >= maxSeen) throw new Refused('busy');
      seen.set(mac, at);
      const fields = typeof request.op === 'string' && Object.hasOwn(OPS, request.op) ? [...ENVELOPE, ...OPS[request.op]] : null;
      const keys = Object.keys(request);
      if (!fields || keys.length !== fields.length || !fields.every(field => Object.hasOwn(request, field))) throw new Refused('bad-request');
      return { ok: true, ...(await handlers[request.op](request)) };
    } catch (error) {
      if (error instanceof Refused) return { ok: false, error: error.code };
      log({ event: 'error', name: error?.name, code: error?.code });
      return { ok: false, error: 'internal' };
    }
  }

  return { handle, sweep, prepare, start, stop, pressure, list: listInstances };
}

/**
 * One request per connection: read a line, answer it, close. Reading the line and writing the answer each have a
 * hard deadline (not an idle timeout, which a client could keep alive a byte at a time); the work in between is
 * bounded by labd itself (START_BUDGET_MS, the docker timeouts).
 */
export function createLabdServer(labd, { readDeadlineMs = 5000, writeDeadlineMs = 5000 } = {}) {
  const server = createServer(socket => {
    const chunks = [];
    let size = 0;
    let taken = false;
    let timer = setTimeout(() => socket.destroy(), readDeadlineMs);
    const reply = answer => {
      if (socket.destroyed) return;
      timer = setTimeout(() => socket.destroy(), writeDeadlineMs);
      socket.end(`${JSON.stringify(answer)}\n`);
    };
    socket.on('error', () => {});
    socket.on('close', () => clearTimeout(timer));
    socket.on('data', chunk => {
      if (taken) return;
      const end = chunk.indexOf(0x0a);
      const length = end < 0 ? chunk.length : end;
      // Checked before anything is kept: a line over the limit is never assembled.
      if (size + length > MAX_LINE_BYTES) {
        taken = true;
        clearTimeout(timer);
        reply({ ok: false, error: 'too-large' });
        return;
      }
      chunks.push(end < 0 ? chunk : chunk.subarray(0, end));
      size += length;
      if (end < 0) return;
      taken = true;
      clearTimeout(timer);
      labd.handle(Buffer.concat(chunks, size)).then(reply);
    });
  });
  server.maxConnections = MAX_CONNECTIONS;
  return server;
}

function positiveInt(value, fallback) {
  if (value === undefined || value === '') return fallback;
  if (!/^[1-9]\d{0,3}$/.test(value)) throw new Error(`not a positive integer: ${value}`);
  return Number(value);
}

async function main() {
  const env = process.env;
  const log = entry => console.log(JSON.stringify(entry));
  // Every path from the environment must stay under its fixed root (the unit sets them; nothing else should).
  // systemd LoadCredential= puts the secret in $CREDENTIALS_DIRECTORY (deploy/coms-labd.service).
  if (!env.LABD_SECRET_FILE && !env.CREDENTIALS_DIRECTORY) throw new Error('neither LABD_SECRET_FILE nor CREDENTIALS_DIRECTORY is set');
  const secretFile = env.LABD_SECRET_FILE
    ? confined(env.LABD_SECRET_FILE, '/etc/coms-labd')
    : confined(join(env.CREDENTIALS_DIRECTORY, 'labd-secret'), '/run/credentials');
  const imagesFile = confined(env.LABD_IMAGES_FILE || '/etc/coms-labd/images.json', '/etc/coms-labd');
  const socketPath = confined(env.LABD_SOCKET || '/run/coms-labd/labd.sock', '/run/coms-labd');
  const labd = createLabd({
    secret: nodeFs.readFileSync(secretFile),
    imagesFile,
    seccompFile: fileURLToPath(new URL('./seccomp.json', import.meta.url)),
    maxRunning: positiveInt(env.LABD_MAX_RUNNING, 8),
    log,
  });
  labd.prepare();
  await labd.sweep().catch(error => log({ event: 'reconcile-failed', code: error.code }));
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
