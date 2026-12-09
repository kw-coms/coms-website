import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AS_OVERHEAD_MB, effectiveLimits, exceededMemory, explicitLimits, validateLimits } from '../problem-limits.mjs';
import { runCode, stageLimits, HIDDEN_CPU_SECONDS, START_CPU_SECONDS } from '../run.mjs';
import { gradeNumberedOutput, loadNumberedProblems, submissionVerdict } from '../numbered-judge.mjs';
import { createClubProblems } from '../club-problems.mjs';

const success = { stdout: '', stderr: '', exitCode: 0, signal: null, timedOut: false, truncated: false };
const MiB = 1024 ** 2;

test('limits: absent fields are valid and default to 1000 ms / 256 MB; ranges are inclusive integers', () => {
  validateLimits({});
  validateLimits({ timeLimitMs: 250, memoryLimitMb: 32 });
  validateLimits({ timeLimitMs: 1000, memoryLimitMb: 256 });
  assert.deepEqual(effectiveLimits({}), { timeLimitMs: 1000, memoryLimitMb: 256 });
  assert.deepEqual(effectiveLimits({ timeLimitMs: 500 }), { timeLimitMs: 500, memoryLimitMb: 256 });
  assert.equal(explicitLimits({ langs: [] }), undefined);
  assert.deepEqual(explicitLimits({ memoryLimitMb: 64 }), { memoryLimitMb: 64 });
  for (const bad of [{ timeLimitMs: 249 }, { timeLimitMs: 1001 }, { timeLimitMs: 3000 }, { timeLimitMs: 1.5 }, { timeLimitMs: '1000' }, { timeLimitMs: null },
    { memoryLimitMb: 31 }, { memoryLimitMb: 257 }, { memoryLimitMb: 64.5 }, { memoryLimitMb: NaN }]) {
    assert.throws(() => validateLimits(bad), RangeError, JSON.stringify(bad));
  }
});

test('the bank loader rejects out-of-range limits and keeps problems without them valid', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'limits-'));
  try {
    const entry = extra => ({ langs: ['c'], cases: [{ stdin: '', expected: '1' }], ...extra });
    const load = async bank => { const file = join(dir, 'bank.json'); await writeFile(file, JSON.stringify(bank)); return loadNumberedProblems(file); };
    assert.deepEqual((await load({ 1: entry({ timeLimitMs: 250, memoryLimitMb: 32 }), 2: entry() }))[1].timeLimitMs, 250);
    await assert.rejects(load({ 1: entry({ timeLimitMs: 100 }) }), /Invalid numbered problem 1/);
    await assert.rejects(load({ 1: entry({ memoryLimitMb: 512 }) }), /Invalid numbered problem 1/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('stageLimits: no memory limit keeps 256 MiB; a limit adds the fixed overhead and never exceeds 256 MiB', () => {
  const as = (lang, memoryMb) => stageLimits(lang, 'run', undefined, memoryMb).find(x => x.startsWith('--as='));
  assert.equal(as('c'), `--as=${256 * MiB}:${256 * MiB}`);
  assert.equal(as('c', 256), as('c'));
  assert.equal(as('python', 256), as('python'));
  assert.equal(as('c', 32), `--as=${(32 + AS_OVERHEAD_MB.c) * MiB}:${(32 + AS_OVERHEAD_MB.c) * MiB}`);
  assert.equal(as('cpp', 32), as('c', 32));
  assert.equal(as('python', 32), `--as=${(32 + AS_OVERHEAD_MB.python) * MiB}:${(32 + AS_OVERHEAD_MB.python) * MiB}`);
  assert.equal(as('python', 250), as('python'));
  // Compile stage and the heap-capped languages are untouched.
  assert.equal(stageLimits('c', 'compile', undefined, 32).find(x => x.startsWith('--as=')), `--as=${1024 ** 3}:${1024 ** 3}`);
  assert.equal(as('java', 32), undefined); assert.equal(as('javascript', 32), undefined);
  // prlimit takes whole seconds: a fractional budget rounds up (the CPU poller enforces the exact value).
  assert.ok(stageLimits('c', 'run', 0.25).includes('--cpu=1:2'));
  assert.ok(stageLimits('python', 'run', 0.75).includes('--cpu=1:2'));
  assert.ok(stageLimits('python', 'run', 3).includes('--cpu=3:4'));
});

test('runCode: hidden cases scale CPU and wall by the problem time limit; defaults and absent limits are today\'s', async () => {
  const cases = [];
  const run = async (lang, limits) => {
    cases.length = 0; let time = 0;
    await runCode({ lang, code: lang === 'java' ? 'class Main {}' : '', tests: ['v'], limits, judge: { hiddenCount: 1, hidden: () => ['h'], accept: () => true } }, {
      now: () => time, cleanup: async () => {}, clearIpc: async () => {},
      executor: async (command, args, options) => { if (options.stage !== 'compile') { cases.push({ command, args, ...options }); time += 10; } return success; },
    });
    return { visible: cases[0], hidden: cases[1] };
  };
  for (const lang of ['c', 'cpp', 'java', 'python', 'javascript']) {
    const today = await run(lang, undefined), explicitDefault = await run(lang, { timeLimitMs: 1000 });
    assert.equal(today.hidden.cpuLimit, HIDDEN_CPU_SECONDS[lang]);
    assert.equal(today.hidden.timeoutMs, HIDDEN_CPU_SECONDS[lang] * 1000 + 1000);
    assert.equal(today.hidden.memoryMb, undefined);
    assert.equal(today.visible.cpuLimit, lang === 'java' ? 4 : 2); assert.equal(today.visible.timeoutMs, 4000); assert.equal(today.visible.memoryMb, undefined);
    assert.equal(explicitDefault.hidden.cpuLimit, today.hidden.cpuLimit); assert.equal(explicitDefault.hidden.timeoutMs, today.hidden.timeoutMs);
    const tight = await run(lang, { timeLimitMs: 250, memoryLimitMb: 32 });
    const factor = HIDDEN_CPU_SECONDS[lang];
    // Java gets the JVM's start-up on top of a tight limit, never past today's budget.
    const tightCpu = Math.min(factor * 0.25 + (START_CPU_SECONDS[lang] ?? 0), factor);
    assert.equal(tight.hidden.cpuLimit, tightCpu); assert.equal(tight.hidden.timeoutMs, Math.round(tightCpu * 1000) + 1000); assert.equal(tight.hidden.memoryMb, 32);
    // A problem's own limit also reaches its visible cases, and only ever lowers today's visible budget.
    assert.equal(tight.visible.cpuLimit, Math.min(lang === 'java' ? 4 : 2, tightCpu)); assert.equal(tight.visible.memoryMb, 32);
    assert.ok(tight.visible.timeoutMs <= 4000);
    // The widest limit a problem may set is today's: nothing gets looser.
    const widest = await run(lang, { timeLimitMs: 1000 });
    assert.equal(widest.hidden.cpuLimit, today.hidden.cpuLimit); assert.equal(widest.hidden.timeoutMs, today.hidden.timeoutMs);
    assert.ok(widest.visible.cpuLimit <= today.visible.cpuLimit); assert.ok(widest.visible.timeoutMs <= today.visible.timeoutMs);
  }
  // Heap flags scale down only.
  assert.ok((await run('java', { memoryLimitMb: 64 })).hidden.args.includes('-Xmx64m'));
  assert.ok((await run('java', { memoryLimitMb: 256 })).hidden.args.includes('-Xmx192m'));
  assert.ok((await run('java', {})).hidden.args.includes('-Xmx192m'));
  assert.ok((await run('javascript', { memoryLimitMb: 32 })).hidden.args.includes('--max-old-space-size=32'));
  assert.ok((await run('javascript', { memoryLimitMb: 256 })).hidden.args.includes('--max-old-space-size=128'));
  assert.ok((await run('javascript', undefined)).hidden.args.includes('--max-old-space-size=128'));
});

test('memory verdict: stderr signatures and an unrequested SIGKILL, only for runs that failed', () => {
  for (const stderr of ["terminate called after throwing an instance of 'std::bad_alloc'", 'MemoryError', 'Exception in thread "main" java.lang.OutOfMemoryError: Java heap space',
    'FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory', 'malloc: Cannot allocate memory']) {
    assert.equal(exceededMemory({ stderr }), true, stderr);
  }
  assert.equal(exceededMemory({ stderr: 'Segmentation fault' }), false);
  assert.equal(exceededMemory({ signal: 'SIGKILL' }), true);
  // A kill the supervisor sent itself (a pipe error, say) is not the container running out of memory.
  assert.equal(exceededMemory({ signal: 'SIGKILL', killed: true }), false);
  assert.equal(exceededMemory({ signal: 'SIGKILL', timedOut: true }), false);
  assert.equal(exceededMemory({ signal: 'SIGKILL', truncated: true }), false);
  const problem = { langs: ['c'], cases: [{ stdin: '', expected: '1' }] };
  const out = run => gradeNumberedOutput(problem, { stage: 'run', results: [run], timeMs: 1 });
  const crash = { exitCode: 1, signal: null, timedOut: false, truncated: false, stdout: '' };
  assert.deepEqual(out({ ...crash, memory: true }).verdicts, ['memory']);
  assert.equal(submissionVerdict(out({ ...crash, memory: true })), 'memory');
  assert.deepEqual(out(crash).verdicts, ['runtime']);
  assert.deepEqual(out({ ...crash, memory: true, timedOut: true }).verdicts, ['timeout']);
  assert.deepEqual(out({ exitCode: 0, signal: null, timedOut: false, truncated: false, stdout: '1', memory: true }).verdicts, ['correct']);
});

test('runCode flags a failed case that died of memory, on visible and hidden cases', async () => {
  let time = 0;
  const r = await runCode({ lang: 'python', code: '', tests: ['v'], judge: { hiddenCount: 1, hidden: () => ['h'], accept: () => true } }, {
    now: () => time, cleanup: async () => {}, clearIpc: async () => {},
    executor: async (command, args, options) => {
      if (options.stage === 'compile') return success;
      time += 10;
      return { ...success, exitCode: options.stdin === 'v' ? 0 : 1, stderr: options.stdin === 'v' ? 'MemoryError' : 'Traceback\nMemoryError' };
    },
  });
  assert.equal(r.results[0].memory, undefined); // exit 0: the program coped with it
  assert.equal(r.results[1].memory, true);
});

test('club problems: limits are validated, kept in the draft, judged under, and shown on the published problem', async () => {
  const draft = limits => ({
    title: 't', statement: 's', inputSpec: '', outputSpec: '', difficultyTier: 3, topics: [], examples: [{ stdin: '1', expected: '1' }],
    tests: Array.from({ length: 5 }, (_, i) => ({ stdin: String(i + 2), expected: String(i + 2) })),
    reference: { lang: 'python', code: 'print(input())' }, compare: 'tokens', ...limits,
  });
  let state = { version: 1, proposals: [], nextNumber: 90_000 };
  const store = { read: async () => structuredClone(state), update: async mutator => { const next = structuredClone(state); const out = mutator(next); state = next; return out; } };
  const bank = {};
  const problems = createClubProblems({ store, numberedProblems: bank, now: () => 1 });
  for (const bad of [{ timeLimitMs: 100 }, { timeLimitMs: 4000 }, { memoryLimitMb: 8 }, { memoryLimitMb: 512 }, { timeLimitMs: 0.5 }, { memoryLimitMb: null }]) {
    await assert.rejects(problems.handle('m:a', { action: 'problem-save', draft: draft(bad) }), /시간 제한은 250~1000ms, 메모리 제한은 32~256MB/, JSON.stringify(bad));
  }
  const plain = (await problems.handle('m:a', { action: 'problem-save', draft: draft({}) })).proposal;
  assert.equal('timeLimitMs' in plain.draft, false);
  assert.equal('timeLimitMs' in (await problems.verification('m:a', plain.id)).problem, false);
  const saved = (await problems.handle('m:a', { action: 'problem-save', draft: draft({ timeLimitMs: 500, memoryLimitMb: 64 }) })).proposal;
  assert.deepEqual([saved.draft.timeLimitMs, saved.draft.memoryLimitMb], [500, 64]);
  const exact = await problems.verification('m:a', saved.id);
  assert.deepEqual([exact.problem.timeLimitMs, exact.problem.memoryLimitMb], [500, 64]);
  await problems.finishVerification('m:a', saved.id, exact.revision, { passed: 6, total: 6, solved: true });
  await problems.handle('m:a', { action: 'problem-submit', id: saved.id, revision: exact.revision });
  const again = await problems.verification('m:c', saved.id, { canManage: true });
  await problems.finishVerification('m:c', saved.id, again.revision, { passed: 6, total: 6, solved: true }, { canManage: true });
  const published = (await problems.handle('m:c', { action: 'problem-publish', id: saved.id, revision: again.revision }, { canManage: true })).proposal;
  assert.deepEqual([bank[published.number].timeLimitMs, bank[published.number].memoryLimitMb], [500, 64]);
  const catalog = (await problems.handle('m:a', { action: 'problem-catalog' })).problems;
  assert.deepEqual([catalog[0].problem.timeLimitMs, catalog[0].problem.memoryLimitMb], [500, 64]);
});

test('runCode refuses limits that skipped validation before they reach prlimit', async () => {
  for (const limits of [{ memoryLimitMb: -1000 }, { timeLimitMs: 0 }, { timeLimitMs: NaN }, { memoryLimitMb: 0.1 }, { timeLimitMs: 3000 }]) {
    await assert.rejects(runCode({ lang: 'c', code: 'int main(){}', tests: ['1'], limits }, { executor: async () => { throw new Error('ran'); }, cleanup: async () => {} }), RangeError, JSON.stringify(limits));
  }
});
