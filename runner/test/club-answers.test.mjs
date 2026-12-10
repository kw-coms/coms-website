import assert from 'node:assert/strict';
import test from 'node:test';
import { access, chmod, symlink, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRunnerServer } from '../server.mjs';
import { createClubAnswers, loadJudgeAnswers, answersFileProblem, loadJudgeAnswersOrEmpty } from '../club-answers.mjs';
import { createClubStore } from '../club-store.mjs';

const bank = { version: 1, answers: {
  'core-sum': { solution: { c: 'int main(void) { return 0; }', python: 'print(1)' }, explain: '합을 출력합니다.' },
  'web-box': { solution: { html: '<p>', css: 'p{}', js: 'x()' }, explain: '' },
} };

// The shipped bank is server-only (docs/server-only-answers.md): checked when COMS_ANSWERS_DIR points at its directory.
test('the server answer bank loads and every entry has code',
  { skip: process.env.COMS_ANSWERS_DIR ? false : 'COMS_ANSWERS_DIR is not set; the answers file is server-only' }, () => {
    const answers = loadJudgeAnswers(join(process.env.COMS_ANSWERS_DIR, 'answers.json'));
    assert.ok(answers.size >= 100);
    for (const [id, entry] of answers) assert.ok(Object.values(entry.solution).some(code => code.length > 0), id);
  });

test('the answer bank is not in the image or the repository', async () => {
  await assert.rejects(access(new URL('../answers.json', import.meta.url)), { code: 'ENOENT' });
  assert.doesNotMatch(await readFile(new URL('../Dockerfile', import.meta.url), 'utf8'), /^COPY .*answers\.json/m);
});

test('an answers file is loaded only when it is a root-owned regular file with no group or other access', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'coms-answers-mode-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, 'answers.json');
  await writeFile(file, JSON.stringify(bank), { mode: 0o600 });
  await chmod(file, 0o600);
  const me = process.getuid();
  assert.equal(answersFileProblem(file, { expectedUid: me }), null);
  assert.match(answersFileProblem(file, { expectedUid: me + 1 }), /owned by uid/, 'wrong owner');
  for (const mode of [0o640, 0o604, 0o660, 0o644]) {
    await chmod(file, mode);
    assert.match(answersFileProblem(file, { expectedUid: me }), /mode is/, `mode ${mode.toString(8)}`);
  }
  await chmod(file, 0o600);
  assert.match(answersFileProblem(directory, { expectedUid: me }), /not a regular file/, 'directory');
  const link = join(directory, 'link.json');
  await symlink(file, link);
  assert.match(answersFileProblem(link, { expectedUid: me }), /symbolic link/, 'symlink');
  assert.match(answersFileProblem(join(directory, 'absent.json'), { expectedUid: me }), /missing/);
  // The loader refuses each of them and reports once; the good file still loads.
  for (const [target, options] of [[file, { expectedUid: me + 1 }], [directory, { expectedUid: me }], [link, { expectedUid: me }]]) {
    const errors = [];
    assert.equal(loadJudgeAnswersOrEmpty(target, error => errors.push(error), options).size, 0);
    assert.equal(errors.length, 1);
    assert.doesNotMatch(errors[0].message, /core-sum|print\(1\)/, 'no content in the report');
  }
  assert.equal(loadJudgeAnswersOrEmpty(file, () => assert.fail('no error expected'), { expectedUid: me }).size, 2);
});

test('answers must be plain objects with supported languages and non-empty code', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'coms-answers-shape-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, 'answers.json');
  const entry = bank.answers['core-sum'];
  for (const body of [
    { version: 1, answers: [] },
    { version: 1, answers: { ok: [] } },
    { version: 1, answers: { ok: { solution: ['int main(void){}'], explain: '' } } },
    { version: 1, answers: { ok: { solution: { cobol: 'x' }, explain: '' } } },
    { version: 1, answers: { ok: { solution: { c: '   ' }, explain: '' } } },
    { version: 1, answers: { ok: { solution: { c: '' }, explain: '' } } },
    { version: 1, answers: { ok: { solution: entry.solution } } },
  ]) {
    await writeFile(file, JSON.stringify(body));
    assert.throws(() => loadJudgeAnswers(file), /Invalid judge answer/);
  }
});

test('a missing or broken answers file is reported once and acts as a bank with no answers', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'coms-answers-missing-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const broken = join(directory, 'broken.json');
  await writeFile(broken, '{ not json');
  await chmod(broken, 0o600);
  for (const file of [join(directory, 'absent.json'), broken, directory]) {
    const errors = [];
    const answers = loadJudgeAnswersOrEmpty(file, error => errors.push(error), { expectedUid: process.getuid() });
    assert.equal(answers.size, 0);
    assert.equal(errors.length, 1);
  }
  const clubAnswers = createClubAnswers({ answers: new Map(), store: createClubStore({
    directory: join(directory, 'club'), filename: 'answers.json', initial: () => ({ version: 1, published: [] }),
  }) });
  assert.deepEqual(await clubAnswers.handle('m:student', { action: 'answer-list' }, { canManage: false }), { published: [], canManage: false });
});

test('an answer bank with a bad entry is refused at startup', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'coms-answers-bank-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, 'answers.json');
  for (const answers of [{ '../x': bank.answers['core-sum'] }, { ok: { solution: {}, explain: '' } }, { ok: { solution: { c: 1 }, explain: '' } }]) {
    await writeFile(file, JSON.stringify({ version: 1, answers }));
    assert.throws(() => loadJudgeAnswers(file), /Invalid judge answer/);
  }
  await writeFile(file, JSON.stringify({ version: 2, answers: {} }));
  assert.throws(() => loadJudgeAnswers(file), /Invalid judge answers/);
});

test('members read an answer only after an admin publishes it, and only admins publish', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'coms-answers-'));
  const bankFile = join(directory, 'bank.json');
  await writeFile(bankFile, JSON.stringify(bank));
  const clubAnswers = createClubAnswers({ answers: loadJudgeAnswers(bankFile), store: createClubStore({
    directory: join(directory, 'club'), filename: 'answers.json', initial: () => ({ version: 1, published: [] }),
  }) });
  const server = createRunnerServer({ trustProxy: true, clubAnswers, logger() {} });
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await rm(directory, { recursive: true, force: true }); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/study/api/club`;
  const post = async (body, { actor = 'member', role = 'USER' } = {}) => {
    const headers = { 'Content-Type': 'application/json', 'X-Runner-Role': role };
    if (actor) headers['X-Runner-Client'] = actor;
    const response = await fetch(url, { method: 'POST', body: JSON.stringify(body), headers });
    return { status: response.status, data: await response.json() };
  };
  const admin = { actor: 'admin', role: 'ADMIN' };

  assert.deepEqual((await post({ action: 'answer-list' })).data, { published: [], canManage: false });
  assert.deepEqual((await post({ action: 'answer-list' }, admin)).data, { published: [], canManage: true });
  assert.equal((await post({ action: 'answer-list' }, { actor: null })).status, 401);

  const hidden = await post({ action: 'answer-get', problem: 'core-sum' });
  assert.equal(hidden.status, 403);
  assert.doesNotMatch(JSON.stringify(hidden.data), /int main|합을 출력/);
  const preview = await post({ action: 'answer-get', problem: 'core-sum' }, admin);
  assert.equal(preview.status, 200);
  assert.deepEqual(preview.data, { problem: 'core-sum', solution: bank.answers['core-sum'].solution, explain: '합을 출력합니다.', published: false });

  assert.equal((await post({ action: 'answer-publish', problem: 'core-sum', published: true })).status, 403);
  assert.equal((await post({ action: 'answer-publish', problem: 'core-sum', published: 'yes' }, admin)).status, 400);
  assert.equal((await post({ action: 'answer-publish', problem: 'nope', published: true }, admin)).status, 404);
  assert.equal((await post({ action: 'answer-get', problem: '../core-sum' }, admin)).status, 404);
  assert.equal((await post({ action: 'answer-get', problem: 'toString' }, admin)).status, 404);
  assert.equal((await post({ action: 'answer-delete', problem: 'core-sum' }, admin)).status, 400);

  assert.deepEqual((await post({ action: 'answer-publish', problem: 'core-sum', published: true }, admin)).data, { problem: 'core-sum', published: true });
  assert.deepEqual((await post({ action: 'answer-publish', problem: 'core-sum', published: true }, admin)).data, { problem: 'core-sum', published: true });
  assert.deepEqual((await post({ action: 'answer-list' })).data, { published: ['core-sum'], canManage: false });
  const shown = await post({ action: 'answer-get', problem: 'core-sum' });
  assert.equal(shown.status, 200);
  assert.equal(shown.data.solution.python, 'print(1)');
  assert.equal((await post({ action: 'answer-get', problem: 'web-box' })).status, 403);

  assert.deepEqual((await post({ action: 'answer-publish', problem: 'core-sum', published: false }, admin)).data, { problem: 'core-sum', published: false });
  assert.equal((await post({ action: 'answer-get', problem: 'core-sum' })).status, 403);
});

test('answer requests answer 503 when the runner has no answer service', async t => {
  const server = createRunnerServer({ trustProxy: true, logger() {} });
  t.after(() => new Promise(resolve => server.close(resolve)));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/study/api/club`, { method: 'POST',
    body: JSON.stringify({ action: 'answer-list' }), headers: { 'Content-Type': 'application/json', 'X-Runner-Client': 'member' } });
  assert.equal(response.status, 503);
});
