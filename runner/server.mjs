import { createServer } from 'node:http';
import { isIP, createConnection } from 'node:net';
import { randomUUID, createHash } from 'node:crypto';
import { lstat, unlink } from 'node:fs/promises';
import * as fsSync from 'node:fs';
import { pathToFileURL } from 'node:url';
import { basename, resolve as resolvePath, sep } from 'node:path';
import { runCode, runnerHealthy } from './run.mjs';
import { createRunQueue, createRateLimiter, createDenyList, createInflight, normalizeIp, QUEUE_TIMEOUT } from './limits.mjs';
import { buildNumberedCode, gradeNumberedOutput, submissionVerdict, loadNumberedProblems, matchesOutput, outputDigest } from './numbered-judge.mjs';
import { loadHiddenCases } from './hidden-cases.mjs';
import { explicitLimits } from './problem-limits.mjs';
import { createJudgeProgress } from './judge-progress.mjs';
import { ClubError, createClubStore } from './club-store.mjs';
import { createClubBattles } from './club-battles.mjs';
import { createClubSocial } from './club-social.mjs';
import { createClubAnswers, loadJudgeAnswersOrEmpty } from './club-answers.mjs';
import { createClubComments } from './club-comments.mjs';
import { createClubTournaments } from './club-tournaments.mjs';
import { createClubProblems } from './club-problems.mjs';

export const MAX_BODY_BYTES = 112 * 1024;
const MAX_CODE_BYTES = 64 * 1024;
const MAX_STDIN_BYTES = 16 * 1024;
const MAX_TESTS_BYTES = 32 * 1024;
const rejected = messageKo => ({ error: 'rejected', messageKo });

export function rateLimitPerMinute(value = process.env.RATE_LIMIT_PER_MIN) {
  if (value === undefined || value === '') return 10;
  if (!/^[1-9]\d*$/.test(String(value)) || !Number.isSafeInteger(Number(value))) throw new Error('RATE_LIMIT_PER_MIN must be a positive integer');
  return Number(value);
}

export function clientIp(request, trustProxy = false) {
  const forwarded = request.headers['x-forwarded-for'];
  if (trustProxy && typeof forwarded === 'string') {
    const last = forwarded.split(',').pop().trim();
    if (isIP(last)) return normalizeIp(last);
  }
  return normalizeIp(request.socket.remoteAddress || 'unknown');
}

const CLIENT_KEY = /^[A-Za-z0-9_-]{1,64}$/;
const TOURNAMENT_ID = /^[a-f0-9]{24}$/;
// Behind nginx the member id arrives in X-Runner-Client (nginx sets it from auth_request_set and
// overwrites anything the client sent). Without TRUST_PROXY (dev) the peer address is the key.
export function clientKey(request, trustProxy = false) {
  if (!trustProxy) return `ip:${clientIp(request, false)}`;
  const header = request.headers['x-runner-client'];
  return typeof header === 'string' && CLIENT_KEY.test(header) ? `m:${header}` : null;
}
const keyHash = key => createHash('sha256').update(String(key)).digest('hex').slice(0, 8);
const errorInfo = error => ({ name: error?.name, message: String(error?.message).replace(/[\x00-\x1f]/g, ' ').slice(0, 200) });

export function validateRequest(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return '요청 본문은 JSON 객체여야 해요.';
  if (!['c', 'cpp', 'java', 'python', 'javascript'].includes(body.lang)) return '지원하지 않는 언어예요.';
  if (typeof body.code !== 'string' || Buffer.byteLength(body.code, 'utf8') > MAX_CODE_BYTES) return '코드는 64 KB 이하의 문자열이어야 해요.';
  if (Object.hasOwn(body, 'battleCode') && (!Object.hasOwn(body, 'problemNumber') ||
      typeof body.battleCode !== 'string' || !/^[A-F0-9]{12}$/.test(body.battleCode))) return '배틀 제출에는 올바른 방 코드와 문제 번호가 필요해요.';
  if (Object.hasOwn(body, 'tournamentId') || Object.hasOwn(body, 'matchId')) {
    if (!Object.hasOwn(body, 'problemNumber') || Object.hasOwn(body, 'battleCode') ||
        typeof body.tournamentId !== 'string' || !TOURNAMENT_ID.test(body.tournamentId) ||
        typeof body.matchId !== 'string' || !TOURNAMENT_ID.test(body.matchId)) return '대회 제출에는 올바른 대회와 경기 번호가 필요해요.';
  }
  if (Object.hasOwn(body, 'problemNumber')) {
    if (!Number.isSafeInteger(body.problemNumber) || body.problemNumber < 1 ||
        Object.hasOwn(body, 'stdin') || Object.hasOwn(body, 'tests')) return '문제 번호 제출에는 표준 입력이나 테스트 입력을 함께 보낼 수 없어요.';
    return null;
  }
  if (Object.hasOwn(body, 'stdin') && Object.hasOwn(body, 'tests')) return '표준 입력과 테스트 입력은 함께 보낼 수 없어요.';
  if (body.stdin !== undefined && (typeof body.stdin !== 'string' || Buffer.byteLength(body.stdin, 'utf8') > MAX_STDIN_BYTES)) return '표준 입력은 16 KB 이하의 문자열이어야 해요.';
  if (Object.hasOwn(body, 'tests')) {
    if (!Array.isArray(body.tests) || body.tests.length < 1 || body.tests.length > 10 ||
        Array.from(body.tests).some(value => typeof value !== 'string' || Buffer.byteLength(value, 'utf8') > MAX_STDIN_BYTES) ||
        body.tests.reduce((total, value) => total + Buffer.byteLength(value, 'utf8'), 0) > MAX_TESTS_BYTES) {
      return '테스트 입력은 1~10개의 문자열이어야 하고, 각 16 KB·전체 32 KB 이하여야 해요.';
    }
  }
  return null;
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    let size = 0, chunks = [], settled = false;
    const fail = message => {
      if (settled) return;
      settled = true; chunks = []; clearTimeout(timer);
      reject(new Error(message)); request.resume();
    };
    const timer = setTimeout(() => fail('요청 본문을 받는 시간이 초과했어요.'), 5000);
    request.on('data', chunk => {
      if (settled) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) fail('요청 본문은 112 KB 이하여야 해요.');
      else chunks.push(chunk);
    });
    request.on('end', () => {
      if (settled) return;
      settled = true; clearTimeout(timer);
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new Error('올바른 JSON 본문을 보내 주세요.')); }
    });
    request.on('error', () => fail('요청 본문을 읽지 못했어요.'));
    request.on('aborted', () => fail('요청이 중단되었어요.'));
  });
}

/** The member's display name, base64url-encoded by nginx from the auth response; null when absent or malformed. */
function memberName(request) {
  const encoded = request.headers['x-runner-name'];
  return typeof encoded === 'string' && /^[A-Za-z0-9_-]{1,256}$/.test(encoded)
    ? Buffer.from(encoded, 'base64url').toString('utf8') : null;
}

/** The member's 기수 digits, forwarded by nginx from the auth response; null when absent or malformed. */
function memberGeneration(request) {
  const value = request.headers['x-runner-generation'];
  return typeof value === 'string' && /^\d{1,3}$/.test(value) ? value : null;
}

/** The member's public profile id, forwarded by nginx from the auth response; null when absent or malformed. */
function memberProfileId(request) {
  const value = request.headers['x-runner-profile-id'];
  return typeof value === 'string' && /^[abcdefghjkmnpqrstvwxyz][abcdefghjkmnpqrstvwxyz23456789]{9}$/.test(value) ? value : null;
}

export function createRunnerServer({
  executor = runCode, healthCheck = runnerHealthy,
  queue = createRunQueue(),
  limiter = createRateLimiter({ limit: rateLimitPerMinute() }),
  clubLimiter = createRateLimiter({ limit: 60 }),
  trustProxy = process.env.TRUST_PROXY === '1',
  logger = entry => console.log(JSON.stringify(entry)),
  onFatal = () => {},
  denyList = { has: () => false },
  inflight = { begin() {}, end() {} },
  numberedProblems = {}, hiddenCases = null, judgeProgress = null,
  clubBattles = null, clubSocial = null, clubTournaments = null, clubProblems = null, clubAnswers = null, clubComments = null,
} = {}) {
  const heldKeys = new Set();
  const server = createServer({ maxHeaderSize: 16 * 1024 }, async (request, response) => {
    const started = Date.now(), id = randomUUID();
    let key, held = false;
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader('Referrer-Policy', 'no-referrer');
    function send(status, payload) {
      if (response.destroyed) return;
      if (!request.complete) response.setHeader('Connection', 'close');
      response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      response.end(JSON.stringify(payload));
      logger({ event: 'request', id, status, durationMs: Date.now() - started, ...(key ? { client: keyHash(key) } : {}) });
    }
    try {
      const path = request.url?.split('?')[0];
      if (request.method === 'GET' && path === '/study/api/health') return healthCheck() ? send(200, { ok: true }) : send(503, { ok: false });
      if (path !== '/study/api/run' && path !== '/study/api/progress' && path !== '/study/api/club') return send(404, rejected('요청한 경로를 찾을 수 없어요.'));
      const method = path === '/study/api/progress' ? 'GET' : 'POST';
      if (request.method !== method) {
        response.setHeader('Allow', method);
        return send(405, rejected('지원하지 않는 요청 방식이에요.'));
      }
      key = clientKey(request, trustProxy);
      if (!key) return send(401, { error: 'unauthorized', messageKo: '로그인한 회원만 코드를 실행할 수 있어요.' });
      if (denyList.has(key)) {
        response.setHeader('Retry-After', String(denyList.remainingSeconds?.(key) ?? 900));
        return send(429, { error: 'rate-limited', messageKo: '이 계정에서 실행기를 불안정하게 만든 요청이 있어 잠시 실행이 제한돼요. 잠시 후 다시 시도해 주세요.' });
      }
      if (path === '/study/api/progress') {
        const query = new URL(request.url, 'http://runner').searchParams;
        if ([...query.keys()].length) {
          const problem = query.get('problem');
          if (query.get('view') !== 'submissions' || (problem !== null && !(/^[1-9]\d{0,15}$/.test(problem) && Number.isSafeInteger(Number(problem))))) {
            return send(400, rejected('조회할 제출 기록을 확인해 주세요.'));
          }
          return send(200, { submissions: judgeProgress && key.startsWith('m:')
            ? await judgeProgress.getSubmissions(key, problem === null ? {} : { number: Number(problem) })
            : [] });
        }
        return send(200, judgeProgress && key.startsWith('m:')
          ? await judgeProgress.get(key)
          : { solved: [], solvedToday: 0, streak: 0 });
      }
      // Cheap header checks first: a request that is refused here must not use up the member's run budget.
      const contentType = request.headers['content-type'] || '';
      if (!/^application\/json\s*(?:;\s*charset\s*=\s*utf-8\s*)?$/i.test(contentType) || request.headers['content-encoding']) return send(400, rejected('압축하지 않은 application/json 본문을 보내 주세요.'));
      if (Number(request.headers['content-length']) > MAX_BODY_BYTES) return send(400, rejected('요청 본문은 112 KB 이하여야 해요.'));
      if (!(path === '/study/api/club' ? clubLimiter : limiter).take(key)) {
        response.setHeader('Retry-After', '60');
        return send(429, { error: 'rate-limited', messageKo: '1분 동안의 실행 요청 한도를 넘었어요. 잠시 기다려 주세요.' });
      }
      let body;
      try { body = await readJson(request); }
      catch (error) { response.setHeader('Connection', 'close'); return send(400, rejected(error.message)); }
      const canManage = key.startsWith('m:') && request.headers['x-runner-role'] === 'ADMIN';
      if (path === '/study/api/club') {
        if (!key.startsWith('m:')) return send(401, { error: 'unauthorized', messageKo: '로그인한 동아리원만 이용할 수 있어요.' });
        const action = body?.action;
        if (typeof action !== 'string' || !/^(battle|sets|vote|tournament|problem|answer|comment|progress)-[a-z]+$/.test(action)) return send(400, rejected('지원하지 않는 요청이에요.'));
        const displayName = memberName(request);
        // Solves recorded before names were kept get the member's name the next time they use the club pages.
        if (judgeProgress && displayName) {
          judgeProgress.rememberName(key, displayName, memberGeneration(request), memberProfileId(request)).catch(error => logger({ event: 'error', id, ...errorInfo(error) }));
        }
        const generation = memberGeneration(request);
        for (const service of [clubComments, clubTournaments]) {
          service?.remember(key, displayName, generation, memberProfileId(request)).catch(error => logger({ event: 'error', id, ...errorInfo(error) }));
        }
        if (action === 'progress-solvers') {
          if (!judgeProgress) return send(503, rejected('푼 사람 목록을 잠시 이용할 수 없어요.'));
          const number = body?.problem;
          if (!Number.isSafeInteger(number) || number < 1) return send(400, rejected('문제 번호를 확인해 주세요.'));
          return send(200, await judgeProgress.getSolvers(number));
        }
        if (action === 'progress-member') {
          if (!judgeProgress) return send(503, rejected('풀이 기록을 잠시 이용할 수 없어요.'));
          const member = body?.studentId;
          if (typeof member !== 'string' || !CLIENT_KEY.test(member)) return send(400, rejected('회원을 확인해 주세요.'));
          return send(200, await judgeProgress.getMemberSolves(member));
        }
        if (action.startsWith('answer-')) {
          if (!clubAnswers) return send(503, rejected('답 보기 기능을 잠시 이용할 수 없어요.'));
          return send(200, await clubAnswers.handle(key, body, { canManage }));
        }
        if (action.startsWith('comment-')) {
          if (!clubComments) return send(503, rejected('후기 기능을 잠시 이용할 수 없어요.'));
          return send(200, await clubComments.handle(key, body, { canManage, displayName, generation: memberGeneration(request), profileId: memberProfileId(request) }));
        }
        if (action.startsWith('problem-')) {
          if (!clubProblems) return send(503, rejected('문제 관리 기능을 잠시 이용할 수 없어요.'));
          return send(200, await clubProblems.handle(key, body, { canManage }));
        }
        if (action.startsWith('tournament-')) {
          if (!clubTournaments) return send(503, rejected('대회 기능을 잠시 이용할 수 없어요.'));
          return send(200, await clubTournaments.handle(key, body, { canManage, displayName, generation: memberGeneration(request), profileId: memberProfileId(request) }));
        }
        const service = action.startsWith('battle-') ? clubBattles : clubSocial;
        if (!service) return send(503, rejected('모임 기능을 잠시 이용할 수 없어요.'));
        return send(200, await service.handle(key, body));
      }
      let verification = null;
      if (body && (body.action === 'problem-verify' || Object.hasOwn(body, 'authoringId'))) {
        if (body.action !== 'problem-verify' || typeof body.authoringId !== 'string' ||
            !/^[a-f0-9]{24}$/.test(body.authoringId) || Object.keys(body).length !== 2) {
          return send(400, rejected('검증할 문제 요청을 확인해 주세요.'));
        }
        if (!key.startsWith('m:')) return send(401, { error: 'unauthorized', messageKo: '로그인한 회원만 검증할 수 있어요.' });
        if (!clubProblems) return send(503, rejected('문제 검증 기능을 잠시 이용할 수 없어요.'));
        verification = await clubProblems.verification(key, body.authoringId, { canManage });
        body = { lang: verification.lang, code: verification.code };
      }
      const problem = validateRequest(body);
      if (problem) return send(400, rejected(problem));
      const numbered = verification?.problem ?? (Object.hasOwn(body, 'problemNumber') ? numberedProblems[body.problemNumber] : null);
      if (Object.hasOwn(body, 'problemNumber') && (!numbered || !numbered.langs.includes(body.lang))) {
        return send(400, rejected('해당 번호의 문제나 언어를 찾을 수 없어요.'));
      }
      // Generated cases belong to the bank's numbers only, never to a club proposal being verified.
      const hidden = numbered && !verification ? hiddenCases?.get(body.problemNumber) : undefined;
      const receivedAt = Date.now();
      if (body.battleCode) {
        if (!clubBattles) return send(503, rejected('배틀 제출을 잠시 이용할 수 없어요.'));
        await clubBattles.assertSubmission(key, body.battleCode, body.problemNumber, receivedAt);
      }
      if (body.tournamentId) {
        if (!clubTournaments || !key.startsWith('m:')) return send(403, rejected('대회 참가자만 제출할 수 있어요.'));
        await clubTournaments.assertSubmission(key, body.tournamentId, body.matchId, body.problemNumber, receivedAt);
      }
      // One in-flight request per member: a single member cannot fill the queue.
      if (heldKeys.has(key)) { response.setHeader('Retry-After', '20'); return send(429, { error: 'busy', messageKo: '이전 실행이 끝난 뒤에 다시 시도해 주세요.' }); }
      heldKeys.add(key); held = true;
      const pending = queue.submit(async () => {
        if (response.destroyed) return null;
        inflight.begin({ clientKey: key, jobId: id, startedAt: Date.now() });
        try {
          if (numbered) return await executor({
            lang: body.lang,
            code: buildNumberedCode(numbered, body.lang, body.code),
            tests: numbered.cases.map(entry => entry.stdin),
            ...(explicitLimits(numbered) ? { limits: explicitLimits(numbered) } : {}),
            ...(hidden ? { judge: {
              hiddenCount: hidden.cases.length,
              hidden: () => hidden.inputs(),
              accept: (index, stdout) => index < numbered.cases.length
                ? matchesOutput(stdout, numbered.cases[index].expected, numbered.compare)
                : outputDigest(stdout, numbered.compare) === hidden.cases[index - numbered.cases.length].sha256,
            } } : {}),
          });
          return await executor(Object.hasOwn(body, 'tests')
            ? { lang: body.lang, code: body.code, tests: body.tests }
            : { lang: body.lang, code: body.code, stdin: body.stdin ?? '' });
        }
        finally { inflight.end(); }
      });
      if (!pending) { response.setHeader('Retry-After', '20'); return send(429, { error: 'busy', messageKo: '실행 대기열이 가득 찼어요. 잠시 후 다시 시도해 주세요.' }); }
      const result = await pending;
      if (result === QUEUE_TIMEOUT) { response.setHeader('Retry-After', '20'); return send(429, { error: 'busy', messageKo: '실행 대기열이 길어 시간 안에 시작하지 못했어요. 잠시 후 다시 시도해 주세요.' }); }
      if (result !== null && numbered) {
        const judge = gradeNumberedOutput(numbered, result, hidden?.cases.length ?? 0);
        if (verification) {
          const proposal = await clubProblems.finishVerification(key, verification.id, verification.revision, judge, { canManage });
          return send(200, { proposal, judge });
        }
        // The room can close while this run is judged: the grade is still returned and counts as practice.
        let battleClosed = false;
        if (body.battleCode) {
          // A correct answer is recorded; a wrong one only re-checks that the room is still open. Both fall back to practice when it closed.
          try {
            if (judge.solved) await clubBattles.recordAccepted(key, body.battleCode, body.problemNumber, receivedAt);
            else await clubBattles.assertSubmission(key, body.battleCode, body.problemNumber, receivedAt);
          } catch (error) { if (error instanceof ClubError && error.status === 409) battleClosed = true; else throw error; }
        }
        if (body.tournamentId && !judge.compileError) {
          await clubTournaments.recordResult(key, body.tournamentId, body.matchId, body.problemNumber, receivedAt,
            { passed: judge.passed, total: judge.total, solved: judge.solved });
        }
        const progress = judgeProgress && key.startsWith('m:')
          ? await judgeProgress.recordAttempt(key, body.problemNumber, judge.solved, {
            lang: body.lang, verdict: submissionVerdict(judge), passed: judge.passed, total: judge.total,
            timeMs: Number.isFinite(judge.timeMs) && judge.timeMs >= 0 ? judge.timeMs : 0,
            context: body.tournamentId ? 'tournament' : body.battleCode && !battleClosed ? 'battle' : 'practice',
          }, memberName(request), memberGeneration(request), memberProfileId(request))
          : { solved: [], solvedToday: 0, streak: 0 };
        send(200, battleClosed ? { judge, progress, battleClosed } : { judge, progress });
      } else if (result !== null) send(200, result);
    } catch (error) {
      if (error instanceof ClubError) return send(error.status, rejected(error.message));
      logger({ event: 'error', id, ...errorInfo(error) });
      // Cleanup failure poisons the runner: answer 503 and let the process exit so the
      // container is recreated (fresh tmpfs). Never keep serving from an unclean sandbox.
      if (!healthCheck()) {
        response.setHeader('Retry-After', '30');
        send(503, { error: 'unavailable', messageKo: '실행기를 다시 시작하는 중이에요. 잠시 후 다시 시도해 주세요.' });
        onFatal({ key });
      } else send(500, rejected('서버에서 요청을 처리하지 못했어요.'));
    }
    finally { if (held) heldKeys.delete(key); if (!request.complete) request.resume(); }
  });
  server.on('close', () => { limiter.close?.(); clubLimiter.close?.(); });
  server.requestTimeout = 10_000;
  server.headersTimeout = 10_000;
  server.keepAliveTimeout = 5000;
  // Worst case: 20 s queue wait + compile 15 s + run 10 s + hidden cases 5 s + cleanup < 55 s. The frontend nginx
  // proxy_read_timeout must be ~58 s (the host default of 60 s is fine).
  server.timeout = 58_000;
  server.maxConnections = 128;
  return server;
}

// LISTEN_SOCKET and DENYLIST_FILE are operator settings, but they name files this process creates, replaces
// and deletes, so each is confined to the directory the compose volume mounts (and nothing else is
// ever touched). Anything outside makes the server refuse to start.
export const SOCKET_DIR = '/run/coms-study';
export const STATE_DIR = '/var/lib/coms-study';
function confine(requested, directory, extension, what) {
  const root = resolvePath(directory);
  const resolved = resolvePath(root, String(requested));
  const name = basename(resolved);
  if (!resolved.startsWith(root + sep) || resolved !== resolvePath(root, name) || !new RegExp(`^[A-Za-z0-9._-]+\\.${extension}$`).test(name)) {
    throw new Error(`${what} must be a *.${extension} file directly inside ${root}`);
  }
  return resolved;
}
export const resolveSocketPath = (requested, directory = SOCKET_DIR) => confine(requested, directory, 'sock', 'LISTEN_SOCKET');
export const resolveStateFile = (requested, directory = STATE_DIR) => confine(requested, directory, 'json', 'DENYLIST_FILE');

export async function listenRunner(server, { socketPath: requestedSocket = process.env.LISTEN_SOCKET, port = process.env.PORT || 8788, host = process.env.HOST || '127.0.0.1', socketDir = SOCKET_DIR } = {}) {
  if (requestedSocket) {
    const socketPath = resolveSocketPath(requestedSocket, socketDir);
    try {
      const existing = await lstat(socketPath);
      if (!existing.isSocket()) throw new Error('LISTEN_SOCKET path already exists');
      const probe = await new Promise(resolve => {
        const connection = createConnection(socketPath);
        connection.setTimeout(1000);
        connection.once('connect', () => { connection.destroy(); resolve('active'); });
        connection.once('error', error => resolve(error.code));
        connection.once('timeout', () => { connection.destroy(); resolve('timeout'); });
      });
      if (probe !== 'ECONNREFUSED') throw new Error('LISTEN_SOCKET path already exists');
      const current = await lstat(socketPath);
      if (current.dev !== existing.dev || current.ino !== existing.ino || !current.isSocket()) throw new Error('LISTEN_SOCKET path changed during probe');
      await unlink(socketPath);
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    const oldMask = process.umask(0o117);
    try { await new Promise((resolve, reject) => { server.once('error', reject); server.listen(socketPath, () => { server.off('error', reject); resolve(); }); }); }
    finally { process.umask(oldMask); }
  } else {
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(Number(port), host, () => { server.off('error', reject); resolve(); }); });
  }
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let server;
  let exiting = false;
  const log = entry => console.log(JSON.stringify(entry));
  const denyFile = process.env.DENYLIST_FILE ? resolveStateFile(process.env.DENYLIST_FILE) : null;
  const denyList = denyFile ? createDenyList({ file: denyFile, fs: fsSync, logger: log }) : undefined;
  const inflight = denyFile ? createInflight({ file: resolvePath(STATE_DIR, 'inflight.json'), fs: fsSync, logger: log }) : undefined;
  const numberedProblems = loadNumberedProblems(resolvePath('/opt/runner', 'numbered-problems.json'));
  const hiddenCases = await loadHiddenCases(resolvePath('/opt/runner', 'numbered-hidden.json'), resolvePath('/opt/runner', 'case-gens'), numberedProblems);
  const judgeProgress = createJudgeProgress({ directory: resolvePath(STATE_DIR, 'judge-progress') });
  const clubDirectory = resolvePath(STATE_DIR, 'club');
  const clubBattles = createClubBattles({ numberedProblems, store: createClubStore({
    directory: clubDirectory, filename: 'battles.json', initial: () => ({ version: 1, rooms: [] }),
  }) });
  const clubSocial = createClubSocial({ numberedProblems, judgeProgress, store: createClubStore({
    directory: clubDirectory, filename: 'social.json', initial: () => ({ version: 1, sets: [], votes: [] }),
  }) });
  const clubTournaments = createClubTournaments({ numberedProblems, store: createClubStore({
    directory: clubDirectory, filename: 'tournaments.json', initial: () => ({ version: 1, events: [] }),
  }) });
  const clubProblems = createClubProblems({
    numberedProblems,
    catalog: JSON.parse(fsSync.readFileSync('/opt/runner/catalog.json', 'utf8')),
    store: createClubStore({
      directory: clubDirectory, filename: 'problems.json', initial: () => ({ version: 1, proposals: [], nextNumber: 90_000 }), maxBytes: 16 * 1024 * 1024,
    }),
  });
  // ponytail: one file holds every problem's comments (16 MiB, 500 per problem); partition per problem if it nears the limit.
  const clubComments = createClubComments({ numberedProblems, judgeProgress, store: createClubStore({
    directory: clubDirectory, filename: 'comments.json', initial: () => ({ version: 1, comments: [] }), maxBytes: 16 * 1024 * 1024,
  }) });
  // The answers live on the server only (docker-compose mounts secrets/answers read-only). A missing or broken file
  // is logged once and acts as an empty bank: no problem has a published answer, grading is unaffected.
  const answersFile = process.env.ANSWERS_FILE || '/server-answers/answers.json';
  const clubAnswers = createClubAnswers({ answers: loadJudgeAnswersOrEmpty(answersFile, error => log({ event: 'answers-disabled', level: 'error', file: answersFile, ...errorInfo(error) })), store: createClubStore({
    directory: clubDirectory, filename: 'answers.json', initial: () => ({ version: 1, published: [] }),
  }) });
  await clubProblems.hydrate();
  // A record left behind means the previous process died mid-job (OOM, SIGKILL, crash): blame its client.
  const crashed = inflight?.recover();
  if (crashed) {
    denyList.add(crashed.clientKey);
    log({ event: 'recovered-inflight', client: keyHash(crashed.clientKey), jobId: crashed.jobId, startedAt: crashed.startedAt });
  }
  server = createRunnerServer({
    denyList, inflight, numberedProblems, hiddenCases, judgeProgress, clubBattles, clubSocial, clubTournaments, clubProblems, clubAnswers, clubComments,
    onFatal({ key } = {}) {
      if (exiting) return;
      exiting = true;
      // The first failing request is the one whose job (or leftovers) broke cleanup.
      if (key) denyList?.add(key);
      console.error(JSON.stringify({ event: 'fatal', reason: 'job cleanup failed; exiting for container restart', ...(key ? { client: keyHash(key) } : {}) }));
      server.close();
      // Give in-flight 503 responses a moment to flush, then die non-zero: tini exits and
      // Docker's restart policy recreates the container.
      setTimeout(() => process.exit(70), 1500);
    },
  });
  listenRunner(server).catch(error => { console.error(error.message); process.exitCode = 1; });
  const shutdown = () => { inflight?.end(); server.close(); setTimeout(() => process.exit(0), 35_000).unref(); };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
