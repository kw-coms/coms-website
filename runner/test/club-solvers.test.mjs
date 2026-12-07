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
