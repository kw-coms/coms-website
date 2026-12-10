import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, writeFile, rm, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { loadHiddenCases, HIDDEN_INPUT_BYTES } from '../hidden-cases.mjs';
import { loadNumberedProblems, matchesOutput, normalizeOutput, outputDigest } from '../numbered-judge.mjs';
import { runCode } from '../run.mjs';
import { createRunnerServer, validateRequest } from '../server.mjs';

const runnerDir = fileURLToPath(new URL('..', import.meta.url));
const sha256 = text => createHash('sha256').update(text).digest('hex');
// A recipe whose input is "<n>\n" repeated: the fake program below answers the sum of the numbers.
const RECIPE = `export const cases = [{ seed: 1, args: { n: 3 } }, { seed: 2, args: { n: 50000 } }];
export const generate = ({ seed, n }) => \`\${n}\\n\${Array.from({ length: n }, (_, i) => (i * 7 + seed) % 100).join(' ')}\\n\`;`;
const inputOf = (seed, n) => `${n}\n${Array.from({ length: n }, (_, i) => (i * 7 + seed) % 100).join(' ')}\n`;
const sumOf = stdin => String(stdin.trim().split(/\s+/).slice(1).reduce((sum, value) => sum + Number(value), 0));
const visible = { langs: ['python'], cases: [{ stdin: '2\n1 2\n', expected: '3' }] };

async function fixture(t, { recipe = RECIPE, problem = visible, entries } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'coms-hidden-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, '1100.mjs'), recipe);
  const bank = entries ?? [[1, 3], [2, 50000]].map(([seed, n]) => ({
    seed, args: { n }, input: sha256(inputOf(seed, n)), sha256: sha256(sumOf(inputOf(seed, n))), bytes: sumOf(inputOf(seed, n)).length,
  }));
  await writeFile(join(dir, 'bank.json'), JSON.stringify({ 1100: bank }));
  return { dir, bank, load: () => loadHiddenCases(join(dir, 'bank.json'), dir, { 1100: problem }) };
}

test('the hidden-case digest matches exactly when the study comparison does', () => {
  const pairs = [['1 2\n', '1\n   2'], ['1 2', '1 2 '], ['a\tb', 'a b'], ['1 2', '12'], ['x\r\ny\n', 'x\ny'], ['x\ny', 'x\n\ny'], ['', '\n'], ['0', '-0']];
  for (const mode of ['tokens', 'lines']) {
    for (const [left, right] of pairs) {
      assert.equal(outputDigest(left, mode) === outputDigest(right, mode), matchesOutput(left, right, mode), `${mode} ${JSON.stringify([left, right])}`);
    }
  }
  assert.equal(normalizeOutput(' 1\n 2 \n'), '1 2');
  // The streamed tokens digest equals the digest of the normalized text, whitespace of every kind included.
  for (const text of ['', ' \n\t', '42', ' 1\n 2 \n', '\uFEFFa\u00a0b\u2028c\r\nd\u3000', 'x'.repeat(70_000) + ' y']) {
    assert.equal(outputDigest(text), sha256(normalizeOutput(text)), JSON.stringify(text.slice(0, 20)));
  }
  // Lines mode is hashed in 65,536-character pieces: '\r\n' and surrogate pairs straddling a piece edge, runs of
  // '\r' and every kind of final line break give the digest of the whole normalized text.
  const edge = 'x'.repeat(65_535);
  for (const text of ['', '\n', '\r', '\r\n', '\n\n', '\r\r\n', 'a\r\nb\r', 'a\n\r', edge + '\r\nb', edge + '\r', edge + '\r\n',
    edge + '\u{1F600}b\n', 'x'.repeat(65_536) + '\r\n', '\r'.repeat(200_000), 'line\r\n'.repeat(30_000) + 'end']) {
    assert.equal(outputDigest(text, 'lines'), sha256(normalizeOutput(text, 'lines')), JSON.stringify([text.length, text.slice(-8)]));
  }
  assert.equal(outputDigest('1 2'), outputDigest('1 2', undefined));
  assert.throws(() => normalizeOutput('1', { float: 0.001 }), /only tokens and lines/);
});

test('the bank loads, generates inputs once on demand and refuses a changed recipe or input', async t => {
  const { dir, bank, load } = await fixture(t);
  const hidden = await load();
  assert.deepEqual(hidden.numbers(), [1100]);
  assert.equal(hidden.get(1101), undefined);
  const entry = hidden.get(1100);
  assert.deepEqual(entry.cases, bank);
  const inputs = entry.inputs();
  assert.deepEqual(inputs, [inputOf(1, 3), inputOf(2, 50000)]);
  assert.equal(hidden.get(1100).inputs(), inputs, 'cached');
  // The recipe now produces another input than the one the fingerprint was made from: refuse, never misjudge.
  const { load: loadChanged } = await fixture(t, { recipe: RECIPE.replace('* 7', '* 8'), entries: bank });
  const changed = (await loadChanged()).get(1100);
  assert.throws(() => changed.inputs(), /input differs from the bank/);
});

test('the loader rejects malformed banks and recipes', async t => {
  const { bank } = await fixture(t);
  const reject = async (options, pattern) => { const { load } = await fixture(t, options); await assert.rejects(load(), pattern); };
  await reject({ entries: bank.slice(0, 1) }, /differs from the bank/);
  await reject({ entries: [{ ...bank[0], sha256: 'x' }, bank[1]] }, /Invalid hidden cases 1100/);
  await reject({ entries: [{ ...bank[0], extra: 1 }, bank[1]] }, /Invalid hidden cases 1100/);
  await reject({ entries: [{ ...bank[0], bytes: 3 * 1024 * 1024 }, bank[1]] }, /Invalid hidden cases 1100/);
  await reject({ entries: Array(6).fill(bank[0]) }, /Invalid hidden cases 1100/);
  await reject({ problem: { ...visible, compare: { float: 0.001 } } }, /Invalid hidden cases 1100/);
  await reject({ recipe: RECIPE.replace('export const generate', 'export const make') }, /Invalid hidden case recipe 1100/);
  await reject({ recipe: RECIPE.replace('seed: 1,', 'seed: 1.5,') }, /Invalid hidden case recipe 1100/);
  const { dir } = await fixture(t);
  await writeFile(join(dir, 'bank.json'), JSON.stringify({ 1100: bank }));
  await assert.rejects(loadHiddenCases(join(dir, 'bank.json'), dir, {}), /Invalid hidden cases 1100/);
  const big = `export const cases = [{ seed: 1, args: {} }];\nexport const generate = () => 'x'.repeat(${HIDDEN_INPUT_BYTES + 1});`;
  const { load } = await fixture(t, { recipe: big, entries: [{ seed: 1, args: {}, input: sha256('x'), sha256: sha256('x'), bytes: 1 }] });
  await assert.rejects(async () => (await load()).get(1100).inputs(), /input is 1048577 bytes/);
});

test('the committed bank loads and every recipe regenerates its recorded inputs', async () => {
  const problems = loadNumberedProblems(join(runnerDir, 'numbered-problems.json'));
  const hidden = await loadHiddenCases(join(runnerDir, 'numbered-hidden.json'), join(runnerDir, 'case-gens'), problems);
  for (const number of hidden.numbers()) {
    const inputs = hidden.get(number).inputs();
    assert.ok(inputs.length >= 3 && inputs.length <= 5, `${number}`);
  }
});

test('reference solutions stay out of the image and the repository', async () => {
  assert.match(await readFile(join(runnerDir, '.dockerignore'), 'utf8'), /^case-gens\/\*\.ref\.\*$/m);
  assert.match(await readFile(join(runnerDir, 'Dockerfile'), 'utf8'), /! find \/opt\/runner\/case-gens -name '\*\.ref\.\*'/);
  const files = await readdir(join(runnerDir, 'case-gens'));
  // The solutions are server-only now (docs/server-only-answers.md), so the recipes have none beside them.
  assert.deepEqual(files.filter(name => name.includes('.ref.')), []);
  // The server reads only the recipes, never a reference solution.
  assert.doesNotMatch(await readFile(join(runnerDir, 'hidden-cases.mjs'), 'utf8'), /\.ref\b/);
});

// The reference solutions are server-only (docs/server-only-answers.md): given COMS_REFS_DIR, every recipe has one.
test('every recipe has a reference solution (needs COMS_REFS_DIR)',
  { skip: process.env.COMS_REFS_DIR ? false : 'COMS_REFS_DIR is not set; the reference solutions are server-only' }, async () => {
    const refs = await readdir(process.env.COMS_REFS_DIR);
    const files = await readdir(join(runnerDir, 'case-gens'));
    for (const recipe of files.filter(name => /^\d+\.mjs$/.test(name))) assert.ok(refs.includes(recipe.replace('.mjs', '.ref.py')), recipe);
  });

function request(server, body) {
  return new Promise(resolve => {
    const data = JSON.stringify(body);
    const incoming = Readable.from([Buffer.from(data)]);
    Object.assign(incoming, { method: 'POST', url: '/study/api/run', complete: true, socket: { remoteAddress: '127.0.0.1' },
      headers: { 'content-type': 'application/json', 'x-runner-client': 'student_1', 'content-length': String(Buffer.byteLength(data)) } });
    server.emit('request', incoming, { destroyed: false, setHeader() {}, writeHead(status) { this.status = status; },
      end(payload) { resolve({ status: this.status, payload: JSON.parse(payload) }); } });
  });
}

// The real runCode loop and grading with a fake process stage: `program(stdin)` plays the submitted solution.
async function submit(t, program, { stage = {}, recipe, body = { lang: 'python', code: 'print(sum)', problemNumber: 1100 }, ...options } = {}) {
  const { load } = await fixture(t, { recipe });
  const hiddenCases = await load();
  const calls = [];
  const server = createRunnerServer({
    logger() {}, ...options, trustProxy: true, numberedProblems: { 1100: visible }, hiddenCases,
    queue: { submit: work => work() }, limiter: { take: () => true, close() {} },
    executor: body => { calls.push(body); return runCode(body, { cleanup: async () => {}, clearIpc: async () => {},
      executor: async (command, args, options) => ({ stdout: program(options.stdin), stderr: `PRIVATE STDERR ${options.stdin.slice(0, 20)}`,
        exitCode: 0, signal: null, timedOut: false, truncated: false, ...stage[options.stdin.length > 1000 ? 'big' : 'small'] }) }); },
  });
  t.after(() => server.close());
  const response = await request(server, body);
  return { ...response, calls };
}

test('a correct solution passes the visible and hidden cases', async t => {
  const { status, payload, calls } = await submit(t, sumOf);
  assert.equal(status, 200);
  assert.deepEqual(payload.judge, { passed: 3, total: 3, solved: true, verdicts: ['correct', 'correct', 'correct'], diagnostics: [],
    compileError: false, stderr: '', timeMs: payload.judge.timeMs, hiddenCount: 2 });
  assert.deepEqual(calls[0].tests, [visible.cases[0].stdin]);
  assert.equal(calls[0].judge.hiddenCount, 2);
  assert.deepEqual(calls[0].judge.hidden(), [inputOf(1, 3), inputOf(2, 50000)]);
});

test('a judge sent with a numbered submission is ignored: the bank supplies the hidden cases', async t => {
  const { status, payload, calls } = await submit(t, sumOf, { body: { lang: 'python', code: 'print(sum)', problemNumber: 1100,
    judge: { hiddenCount: 0, hidden: ['client input'], accept: true } } });
  assert.equal(status, 200);
  assert.equal(payload.judge.hiddenCount, 2);
  assert.equal(calls[0].judge.hiddenCount, 2);
  assert.equal(typeof calls[0].judge.accept, 'function');
  assert.deepEqual(calls[0].judge.hidden(), [inputOf(1, 3), inputOf(2, 50000)]);
});

test('a club proposal being verified runs without hidden cases', async t => {
  const finished = [];
  const clubProblems = {
    verification: async () => ({ id: 'p1', revision: 1, lang: 'python', code: 'print(sum)', problem: visible }),
    finishVerification: async (key, id, revision, judge) => { finished.push(judge); return { id }; },
  };
  const { status, payload, calls } = await submit(t, sumOf, { clubProblems,
    body: { action: 'problem-verify', authoringId: 'a'.repeat(24) } });
  assert.equal(status, 200, JSON.stringify(payload));
  assert.equal(calls[0].judge, undefined);
  assert.deepEqual(payload.judge.verdicts, ['correct']);
  assert.equal(payload.judge.hiddenCount, undefined);
  assert.equal(finished.length, 1);
});

test('a recipe that no longer reproduces the bank fails the submission (500) without recording it', async t => {
  const attempts = [];
  const judgeProgress = { recordAttempt: async (...args) => { attempts.push(args); return { solved: [], solvedToday: 0, streak: 0 }; } };
  const events = [];
  const { status, payload, calls } = await submit(t, sumOf, { recipe: RECIPE.replace('* 7', '* 8'), judgeProgress, logger: event => events.push(event) });
  assert.equal(status, 500);
  assert.match(events.find(event => event.event === 'error')?.message ?? '', /input differs from the bank/);
  assert.equal(payload.error, 'rejected');
  assert.equal(calls.length, 1);
  assert.deepEqual(attempts, []);
});

test('a hidden wrong answer or timeout reports its case without the input or any output', async t => {
  const wrong = await submit(t, stdin => stdin.length > 1000 ? '0' : sumOf(stdin));
  assert.equal(wrong.payload.judge.solved, false);
  assert.deepEqual(wrong.payload.judge.verdicts, ['correct', 'correct', 'wrong']);
  const slow = await submit(t, sumOf, { stage: { big: { timedOut: true, exitCode: null, signal: 'SIGKILL' } } });
  assert.deepEqual(slow.payload.judge.verdicts, ['correct', 'correct', 'timeout']);
  const first = await submit(t, stdin => stdin.startsWith('3\n') ? 'nope' : sumOf(stdin));
  assert.deepEqual(first.payload.judge.verdicts, ['correct', 'wrong', 'skipped']);
  const visibleWrong = await submit(t, () => '0');
  assert.deepEqual(visibleWrong.payload.judge.verdicts, ['wrong', 'skipped', 'skipped']);
  for (const { payload } of [wrong, slow, first, visibleWrong]) {
    const text = JSON.stringify(payload);
    assert.equal(payload.judge.hiddenCount, 2);
    assert.doesNotMatch(text, /PRIVATE|50000|1 8 15|"stdout"|"stdin"|"input"|"sha256"/);
  }
});

test('member-supplied stdin and tests keep their 16 KB limits and cannot carry a judge', async t => {
  const body = { lang: 'python', code: 'print(1)' };
  assert.equal(validateRequest({ ...body, stdin: 'x'.repeat(16 * 1024) }), null);
  assert.match(validateRequest({ ...body, stdin: 'x'.repeat(16 * 1024 + 1) }), /16 KB/);
  assert.match(validateRequest({ ...body, tests: ['x'.repeat(16 * 1024 + 1)] }), /16 KB/);
  const calls = [];
  const server = createRunnerServer({ trustProxy: true, logger() {}, queue: { submit: work => work() }, limiter: { take: () => true, close() {} },
    executor: async run => { calls.push(run); return { ok: true, stage: 'run', results: [] }; } });
  t.after(() => server.close());
  await request(server, { ...body, tests: ['x'], judge: { hidden: ['y'.repeat(100_000)], accept: true } });
  await request(server, { ...body, stdin: 'x', judge: { hidden: ['y'] } });
  assert.deepEqual(calls, [{ ...body, tests: ['x'] }, { ...body, stdin: 'x' }]);
});
