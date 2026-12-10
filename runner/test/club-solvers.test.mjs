import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRunnerServer } from '../server.mjs';
import { createJudgeProgress } from '../judge-progress.mjs';

const encoded = name => Buffer.from(name).toString('base64url');

test('a graded solve keeps the forwarded name and the club lists solvers to members only', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'coms-club-solvers-'));
  const judgeProgress = createJudgeProgress({ directory: join(directory, 'progress') });
  const numberedProblems = { 1001: { langs: ['python'], cases: [{ stdin: '', expected: '42' }] } };
  const server = createRunnerServer({
    trustProxy: true, numberedProblems, judgeProgress, logger() {},
    executor: async ({ code }) => ({ stage: 'run', results: [{ stdout: code, exitCode: 0 }] }),
  });
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await rm(directory, { recursive: true, force: true }); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/study/api`;
  const post = async (path, body, actor, name) => {
    const headers = { 'Content-Type': 'application/json' };
    if (actor) headers['X-Runner-Client'] = actor;
    if (name) headers['X-Runner-Name'] = name;
    const response = await fetch(base + path, { method: 'POST', body: JSON.stringify(body), headers });
    return { status: response.status, data: await response.json() };
  };

  const graded = await post('/run', { problemNumber: 1001, lang: 'python', code: '42' }, 'alpha', encoded('김코딩'));
  assert.equal(graded.status, 200);
  assert.equal(graded.data.judge.solved, true);
  await post('/run', { problemNumber: 1001, lang: 'python', code: '41' }, 'beta', encoded('오답 회원'));

  const listed = await post('/club', { action: 'progress-solvers', problem: 1001 }, 'beta');
  assert.equal(listed.status, 200);
  assert.equal(listed.data.total, 1);
  assert.equal(listed.data.solvers[0].name, '김코딩');
  assert.ok(Number.isSafeInteger(listed.data.solvers[0].solvedAt));
  assert.deepEqual((await post('/club', { action: 'progress-solvers', problem: 2 }, 'beta')).data, { total: 0, solvers: [] });
  for (const problem of [0, '1001', 1.5, null]) assert.equal((await post('/club', { action: 'progress-solvers', problem }, 'beta')).status, 400);
  assert.equal((await post('/club', { action: 'progress-solvers', problem: 1001 })).status, 401);
  // A malformed name header is ignored rather than stored.
  await post('/club', { action: 'progress-solvers', problem: 1001 }, 'alpha', '!!');
  assert.equal((await post('/club', { action: 'progress-solvers', problem: 1001 }, 'alpha')).data.solvers[0].name, '김코딩');
});

test('a member profile reads another member\'s solved numbers only, members only', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'coms-club-member-'));
  const judgeProgress = createJudgeProgress({ directory: join(directory, 'progress') });
  const numberedProblems = {
    1001: { langs: ['python'], cases: [{ stdin: '', expected: '42' }] },
    1002: { langs: ['python'], cases: [{ stdin: '', expected: '42' }] },
  };
  const server = createRunnerServer({
    trustProxy: true, numberedProblems, judgeProgress, logger() {},
    executor: async ({ code }) => ({ stage: 'run', results: [{ stdout: code, exitCode: 0 }] }),
  });
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await rm(directory, { recursive: true, force: true }); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/study/api`;
  const post = async (path, body, actor) => {
    const headers = { 'Content-Type': 'application/json' };
    if (actor) headers['X-Runner-Client'] = actor;
    const response = await fetch(base + path, { method: 'POST', body: JSON.stringify(body), headers });
    return { status: response.status, data: await response.json() };
  };

  await post('/run', { problemNumber: 1002, lang: 'python', code: '42' }, '2026000001');
  await post('/run', { problemNumber: 1001, lang: 'python', code: '42' }, '2026000001');
  await post('/run', { problemNumber: 1001, lang: 'python', code: '41' }, '2026000001');

  const read = await post('/club', { action: 'progress-member', studentId: '2026000001' }, '2026000002');
  assert.equal(read.status, 200);
  assert.deepEqual(Object.keys(read.data).sort(), ['recent', 'solved']);
  assert.deepEqual(read.data.solved, [1001, 1002]);
  assert.deepEqual(read.data.recent.map(({ number }) => number).sort(), [1001, 1002]);
  for (const entry of read.data.recent) assert.deepEqual(Object.keys(entry).sort(), ['at', 'number']);
  assert.ok(!JSON.stringify(read.data).includes('"code"') && !JSON.stringify(read.data).includes('submissions'));

  assert.deepEqual((await post('/club', { action: 'progress-member', studentId: '2026000009' }, '2026000002')).data, { solved: [], recent: [] });
  for (const studentId of ['', '../x', 'a'.repeat(65), 7, null]) {
    assert.equal((await post('/club', { action: 'progress-member', studentId }, '2026000002')).status, 400);
  }
  assert.equal((await post('/club', { action: 'progress-member', studentId: '2026000001' })).status, 401);
});

test('a solver carries the student id and 기수 that open the profile; a bad 기수 header is ignored', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'coms-club-solver-ids-'));
  const judgeProgress = createJudgeProgress({ directory: join(directory, 'progress') });
  const numberedProblems = { 1001: { langs: ['python'], cases: [{ stdin: '', expected: '42' }] } };
  const server = createRunnerServer({
    trustProxy: true, numberedProblems, judgeProgress, logger() {},
    executor: async ({ code }) => ({ stage: 'run', results: [{ stdout: code, exitCode: 0 }] }),
  });
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await rm(directory, { recursive: true, force: true }); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/study/api`;
  const post = async (path, body, actor, name, generation, profileId) => {
    const headers = { 'Content-Type': 'application/json', 'X-Runner-Client': actor };
    if (name) headers['X-Runner-Name'] = name;
    if (generation) headers['X-Runner-Generation'] = generation;
    if (profileId) headers['X-Runner-Profile-Id'] = profileId;
    const response = await fetch(base + path, { method: 'POST', body: JSON.stringify(body), headers });
    return { status: response.status, data: await response.json() };
  };
  await post('/run', { problemNumber: 1001, lang: 'python', code: '42' }, '2021000001', encoded('홍길동'), '60', 'k7m2xq9p4d');
  await post('/run', { problemNumber: 1001, lang: 'python', code: '42' }, 'staff1', encoded('운영진'), undefined, 'not-a-profile-id');
  await post('/run', { problemNumber: 1001, lang: 'python', code: '42' }, '2021000002', encoded('김철수'), '0');

  const { data } = await post('/club', { action: 'progress-solvers', problem: 1001 }, '2021000003');
  const byName = Object.fromEntries(data.solvers.map(solver => [solver.name, solver]));
  assert.equal(byName['홍길동'].profileId, 'k7m2xq9p4d');
  // The student id never reaches the runner's state or its answers.
  assert.equal(JSON.stringify(data).includes('2021000001'), false);
  assert.equal(byName['홍길동'].generation, '60');
  // No 기수 header, or one that is not a number: the name stands alone.
  assert.equal('profileId' in byName['운영진'], false);
  assert.equal('generation' in byName['운영진'], false);
  assert.equal('generation' in byName['김철수'], false);
  // A 기수 change reaches the stored record the next time the member opens a club page.
  await post('/club', { action: 'progress-solvers', problem: 1001 }, '2021000001', encoded('홍길동'), '61', 'k7m2xq9p4d');
  assert.equal((await post('/club', { action: 'progress-solvers', problem: 1001 }, '2021000003')).data.solvers.find(solver => solver.name === '홍길동').generation, '61');
});
