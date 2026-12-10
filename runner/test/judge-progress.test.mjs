import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createJudgeProgress } from '../judge-progress.mjs';

const member = 'm:student_123';

async function withDirectory(t) {
  const root = await mkdtemp(join(tmpdir(), 'coms-judge-progress-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return join(root, 'progress');
}

test('first solutions persist by member without writing an identifier to disk', async t => {
  const directory = await withDirectory(t);
  let time = Date.parse('2026-11-23T14:59:59.999Z');
  const progress = createJudgeProgress({ directory, now: () => time });
  assert.deepEqual(await progress.get(member), { solved: [], solvedToday: 0, streak: 0 });
  assert.deepEqual(await progress.recordSolved(member, 1100), { solved: [1100], solvedToday: 1, streak: 1 });
  assert.deepEqual(await progress.recordSolved(member, 1100), { solved: [1100], solvedToday: 1, streak: 1 });
  assert.deepEqual(await progress.recordSolved('m:another', 1101), { solved: [1101], solvedToday: 1, streak: 1 });
  const files = await readdir(directory);
  assert.equal(files.length, 2);
  assert.ok(files.every(file => /^[a-f0-9]{64}\.json$/.test(file)));
  assert.ok(files.every(file => !file.includes('student') && !file.includes('another')));
  assert.equal((await stat(directory)).mode & 0o777, 0o700);
  for (const file of files) assert.equal((await stat(join(directory, file))).mode & 0o777, 0o600);
  const saved = JSON.parse(await readFile(join(directory, `${createHash('sha256').update(member).digest('hex')}.json`), 'utf8'));
  assert.deepEqual(saved.solved.map(({ number }) => number), [1100]);
  time = Date.parse('2026-11-23T15:00:00.000Z');
  assert.deepEqual(await createJudgeProgress({ directory, now: () => time }).get(member), { solved: [1100], solvedToday: 0, streak: 1 });
});

test('streak follows Korean calendar days and a second solve on the same day counts once', async t => {
  const directory = await withDirectory(t);
  let time = Date.parse('2026-12-31T14:59:59Z');
  const progress = createJudgeProgress({ directory, now: () => time });
  await progress.recordSolved(member, 1100);
  time = Date.parse('2026-12-31T15:00:00Z');
  assert.deepEqual(await progress.recordSolved(member, 1101), { solved: [1100, 1101], solvedToday: 1, streak: 2 });
  assert.deepEqual(await progress.recordSolved(member, 1102), { solved: [1100, 1101, 1102], solvedToday: 2, streak: 2 });
  time = Date.parse('2027-01-02T15:00:00Z');
  assert.deepEqual(await progress.get(member), { solved: [1100, 1101, 1102], solvedToday: 0, streak: 0 });
  assert.deepEqual(await progress.recordSolved(member, 1103), { solved: [1100, 1101, 1102, 1103], solvedToday: 1, streak: 1 });
});

test('statistics count distinct solvers and new graded submissions while preserving older records', async t => {
  const directory = await withDirectory(t);
  const progress = createJudgeProgress({ directory });
  await progress.recordAttempt(member, 1100, false);
  await progress.recordAttempt(member, 1100, true);
  await progress.recordAttempt(member, 1100, true);
  await progress.recordAttempt('m:another', 1100, false);
  await progress.recordAttempt('m:another', 1100, true);
  const legacy = join(directory, `${createHash('sha256').update('m:legacy').digest('hex')}.json`);
  await writeFile(legacy, JSON.stringify({ version: 1, solved: [{ number: 1100, day: 20000 }] }));
  assert.deepEqual((await progress.getStats())[1100], { solved: 3, accepted: 3, wrong: 2 });
  assert.deepEqual((await createJudgeProgress({ directory }).getStats())[1100], { solved: 3, accepted: 3, wrong: 2 });
});

test('concurrent writes for one member retain every number and reads wait for them', async t => {
  const directory = await withDirectory(t);
  const progress = createJudgeProgress({ directory, now: () => Date.parse('2026-11-23T10:00:00Z') });
  const writes = Array.from({ length: 40 }, (_, index) => progress.recordSolved(member, 2000 + index));
  const read = progress.get(member);
  await Promise.all(writes);
  const result = await read;
  assert.deepEqual(result.solved, Array.from({ length: 40 }, (_, index) => 2000 + index));
  assert.equal(result.solvedToday, 40);
  const secondInstance = createJudgeProgress({ directory, now: () => Date.parse('2026-11-23T10:00:00Z') });
  await Promise.all([progress.recordSolved(member, 2040), secondInstance.recordSolved(member, 2041)]);
  assert.deepEqual((await secondInstance.get(member)).solved.slice(-2), [2040, 2041]);
  assert.deepEqual(await createJudgeProgress({ directory }).get('m:unrelated'), { solved: [], solvedToday: 0, streak: 0 });
});

test('invalid input and damaged records fail without replacing existing data', async t => {
  const directory = await withDirectory(t);
  const progress = createJudgeProgress({ directory });
  await assert.rejects(progress.recordSolved('../bad', 1100), /authenticated member key/);
  await assert.rejects(progress.recordSolved(member, 0), /positive problem number/);
  await progress.recordSolved(member, 1100);
  const file = join(directory, `${createHash('sha256').update(member).digest('hex')}.json`);
  await writeFile(file, '{broken', 'utf8');
  await assert.rejects(progress.recordSolved(member, 1101), SyntaxError);
  assert.equal(await readFile(file, 'utf8'), '{broken');
  assert.deepEqual((await readdir(directory)).filter(name => name.endsWith('.tmp')), []);
  const duplicate = { version: 1, solved: [], attempts: [
    { number: 1100, accepted: 1, wrong: 0 }, { number: 1100, accepted: 0, wrong: 1 },
  ] };
  await writeFile(file, JSON.stringify(duplicate));
  // vote-stats is read by other members: one damaged file is skipped, not a 500.
  assert.deepEqual(await progress.getStats(), {});
});

const detail = (extra = {}) => ({ lang: 'python', verdict: 'wrong', passed: 1, total: 3, timeMs: 12.6, context: 'practice', ...extra });

test('submission history: newest first, filter, cap 200, rounding, and aggregates unchanged', async t => {
  const directory = await withDirectory(t);
  let time = 1_000_000;
  const progress = createJudgeProgress({ directory, now: () => time++ });
  assert.deepEqual(await progress.getSubmissions(member), []);
  await progress.recordAttempt(member, 1100, false, detail());
  await progress.recordAttempt(member, 1101, true, detail({ verdict: 'accepted', passed: 3, context: 'battle', lang: 'c++' }));
  await progress.recordAttempt(member, 1100, false); // no detail: counts but no history entry
  const all = await progress.getSubmissions(member);
  assert.deepEqual(all.map(entry => entry.number), [1101, 1100]);
  assert.match(all[0].id, /^[0-9a-f]{12}$/);
  assert.equal(all[1].timeMs, 13);
  assert.ok(all[1].at >= 1_000_000 && all[0].at > all[1].at);
  assert.deepEqual(Object.keys(all[0]).sort(), ['at', 'context', 'id', 'lang', 'number', 'passed', 'timeMs', 'total', 'verdict']);
  assert.deepEqual((await progress.getSubmissions(member, { number: 1100 })).map(entry => entry.number), [1100]);
  assert.deepEqual(await progress.getSubmissions(member, { number: 9 }), []);
  assert.deepEqual(await progress.getSubmissions('m:other'), []);
  assert.deepEqual((await progress.getStats())[1100], { solved: 0, accepted: 0, wrong: 2 });
  for (let index = 0; index < 205; index++) await progress.recordAttempt(member, 3000 + index, false, detail());
  const capped = await progress.getSubmissions(member);
  assert.equal(capped.length, 200);
  assert.equal(capped[0].number, 3204);
  assert.equal(capped.at(-1).number, 3005);
  assert.equal(new Set(capped.map(entry => entry.id)).size, 200);
});

test('old files without submissions stay readable and gain history; invalid detail leaves the file untouched', async t => {
  const directory = await withDirectory(t);
  const progress = createJudgeProgress({ directory });
  const file = join(directory, `${createHash('sha256').update(member).digest('hex')}.json`);
  await progress.recordSolved(member, 1100);
  const before = await readFile(file, 'utf8');
  assert.equal('submissions' in JSON.parse(before), false);
  assert.deepEqual(await progress.getSubmissions(member), []);
  const bad = [null, [], 'x', detail({ lang: 'Python' }), detail({ lang: '' }), detail({ lang: 'x'.repeat(17) }), detail({ lang: 5 }),
    detail({ verdict: 'correct' }), detail({ context: 'other' }), detail({ passed: -1 }), detail({ passed: 4 }), detail({ passed: 1.5 }),
    detail({ total: 2 ** 60 }), detail({ timeMs: -1 }), detail({ timeMs: Infinity }), detail({ timeMs: NaN }), detail({ timeMs: '5' })];
  for (const value of bad) {
    await assert.rejects(progress.recordAttempt(member, 1100, false, value), TypeError, JSON.stringify(value));
    assert.equal(await readFile(file, 'utf8'), before);
  }
  await progress.recordAttempt(member, 1100, false, detail());
  assert.equal((await progress.getSubmissions(member)).length, 1);
  const saved = JSON.parse(await readFile(file, 'utf8'));
  saved.submissions[0].verdict = 'bogus';
  await writeFile(file, JSON.stringify(saved));
  // A damaged log entry is dropped; the member keeps their attempts and can keep submitting.
  assert.deepEqual(await progress.getSubmissions(member), []);
  assert.equal((await progress.get(member)).solved.length, saved.solved.length);
  await progress.recordAttempt(member, 1100, true, detail({ verdict: 'accepted', passed: 3 }));
  assert.deepEqual((await progress.getSubmissions(member)).map(entry => entry.verdict), ['accepted']);
  await writeFile(file, JSON.stringify({ ...saved, submissions: 'not a list' }));
  assert.deepEqual(await progress.getSubmissions(member), []);
});

test('solvers list names in solve order, older day-only solves first in their day, and never create records', async t => {
  const directory = await withDirectory(t);
  let time = Date.parse('2026-12-01T03:00:00Z');
  const progress = createJudgeProgress({ directory, now: () => time });
  assert.deepEqual(await progress.getSolvers(1100), { total: 0, solvers: [] });

  await progress.recordAttempt('m:second', 1100, true, undefined, '둘째');
  time += 60_000;
  await progress.recordAttempt('m:third', 1100, false, undefined, '셋째');
  await progress.recordAttempt('m:third', 1100, true, undefined, '셋째');
  time += 60_000;
  await progress.recordAttempt('m:fourth', 1100, true, undefined, ' 공백 ');
  // A solve stored before solve times and names existed only knows its KST day.
  const legacy = join(directory, `${createHash('sha256').update('m:legacy').digest('hex')}.json`);
  await writeFile(legacy, JSON.stringify({ version: 1, solved: [{ number: 1100, day: Math.floor((time + 9 * 3_600_000) / 86_400_000) }] }), { mode: 0o600 });

  const listed = await progress.getSolvers(1100);
  assert.equal(listed.total, 4);
  assert.deepEqual(listed.solvers.map(({ name }) => name), [null, '둘째', '셋째', null]);
  assert.equal(listed.solvers[0].solvedAt, Date.parse('2026-11-30T15:00:00Z'));
  assert.equal(listed.solvers[1].solvedAt, Date.parse('2026-12-01T03:00:00Z'));

  await progress.rememberName('m:legacy', '예전 회원');
  await progress.rememberName('m:nobody', '기록 없음');
  await progress.rememberName('m:second', 'x'.repeat(41));
  assert.deepEqual((await progress.getSolvers(1100)).solvers.map(({ name }) => name), ['예전 회원', '둘째', '셋째', null]);
  assert.equal((await readdir(directory)).length, 4);
  assert.deepEqual(await progress.getSolvers(1101), { total: 0, solvers: [] });
});

test('a damaged name or solve time is dropped without losing the solved list', async t => {
  const directory = await withDirectory(t);
  const progress = createJudgeProgress({ directory, now: () => Date.parse('2026-12-01T03:00:00Z') });
  const file = join(directory, `${createHash('sha256').update(member).digest('hex')}.json`);
  await progress.get(member);
  await writeFile(file, JSON.stringify({ version: 1, name: '\u0007bell', solved: [{ number: 7, day: 20000, at: -1 }] }), { mode: 0o600 });
  assert.deepEqual((await progress.get(member)).solved, [7]);
  assert.deepEqual((await progress.getSolvers(7)).solvers, [{ name: null, solvedAt: 20000 * 86_400_000 - 9 * 3_600_000 }]);
});

test('a battle or tournament solve stays off the solver list until the member solves it in practice', async t => {
  const directory = await withDirectory(t);
  let time = Date.parse('2026-12-01T03:00:00Z');
  const progress = createJudgeProgress({ directory, now: () => time });
  const detail = context => ({ lang: 'python', verdict: 'accepted', passed: 1, total: 1, timeMs: 5, context });
  await progress.recordAttempt('m:fighter', 1100, true, detail('tournament'), '대회 참가자');
  await progress.recordAttempt('m:duelist', 1100, true, detail('battle'), '배틀 참가자');
  assert.deepEqual(await progress.getSolvers(1100), { total: 0, solvers: [] });
  assert.deepEqual((await progress.get('m:fighter')).solved, [1100]);
  time += 3_600_000;
  await progress.recordAttempt('m:fighter', 1100, true, detail('practice'), '대회 참가자');
  await progress.recordAttempt('m:duelist', 1100, true, detail('battle'), '배틀 참가자');
  assert.deepEqual(await progress.getSolvers(1100), { total: 1, solvers: [{ name: '대회 참가자', studentId: 'fighter', solvedAt: Date.parse('2026-12-01T04:00:00Z') }] });
});

test('older records: contest-only solves stay hidden and a damaged file does not hide everyone else', async t => {
  const directory = await withDirectory(t);
  const progress = createJudgeProgress({ directory, now: () => Date.parse('2026-12-01T03:00:00Z') });
  await progress.recordAttempt('m:fresh', 1100, true, undefined, '새 기록');
  const file = key => join(directory, `${createHash('sha256').update(key).digest('hex')}.json`);
  const accepted = context => ({ id: 'a1b2c3d4e5f6', number: 1100, lang: 'python', verdict: 'accepted', passed: 1, total: 1, timeMs: 3, context, at: 1 });
  await writeFile(file('m:legacy-contest'), JSON.stringify({ version: 1, name: '대회만', solved: [{ number: 1100, day: 20000 }], submissions: [accepted('tournament')] }), { mode: 0o600 });
  await writeFile(file('m:legacy-mixed'), JSON.stringify({ version: 1, name: '연습도', solved: [{ number: 1100, day: 20000 }], submissions: [accepted('battle'), accepted('practice')] }), { mode: 0o600 });
  await writeFile(file('m:broken'), '{"version":1,"solved":[{"number":"x"}]}', { mode: 0o600 });
  assert.deepEqual((await progress.getSolvers(1100)).solvers.map(({ name }) => name), ['연습도', '새 기록']);
  // Stats follow the same rules: contest-only solves are not counted and the damaged file is skipped.
  assert.equal((await progress.getStats())[1100].solved, 2);
  // Solving it in practice later lists the member at that time, not at the old contest day.
  await progress.recordAttempt('m:legacy-contest', 1100, true, { lang: 'python', verdict: 'accepted', passed: 1, total: 1, timeMs: 3, context: 'practice' });
  assert.deepEqual((await progress.getSolvers(1100)).solvers.find(({ name }) => name === '대회만'), { name: '대회만', solvedAt: Date.parse('2026-12-01T03:00:00Z') });
});

test('contest attempts stay out of public stats after the submission log rolls over', async t => {
  const directory = await withDirectory(t);
  const progress = createJudgeProgress({ directory });
  await progress.recordAttempt(member, 1100, false, detail({ context: 'battle' }));
  await progress.recordAttempt(member, 1100, true, detail({ verdict: 'accepted', passed: 3, context: 'battle' }));
  for (let index = 0; index < 205; index++) await progress.recordAttempt(member, 3000, false, detail());
  assert.equal((await progress.getSubmissions(member, { number: 1100 })).length, 0, 'the log no longer has the battle entries');
  assert.deepEqual((await progress.getStats())[1100], { solved: 0, accepted: 0, wrong: 0 });
});

test('a member profile shows practice solves, newest first, and hides contest-only ones and damaged files', async t => {
  const directory = await withDirectory(t);
  let time = Date.parse('2026-12-01T03:00:00Z');
  const progress = createJudgeProgress({ directory, now: () => time });
  const detail = context => ({ lang: 'python', verdict: 'accepted', passed: 1, total: 1, timeMs: 5, context });
  assert.deepEqual(await progress.getMemberSolves('nobody'), { solved: [], recent: [] });
  await progress.recordAttempt('m:2026000001', 1200, true, detail('practice'));
  time += 60_000;
  await progress.recordAttempt('m:2026000001', 1100, true, detail('practice'));
  await progress.recordAttempt('m:2026000001', 1300, true, detail('tournament'));
  assert.deepEqual(await progress.getMemberSolves('2026000001'), {
    solved: [1100, 1200],
    recent: [{ number: 1100, at: time }, { number: 1200, at: time - 60_000 }],
  });
  await writeFile(join(directory, `${createHash('sha256').update('m:broken').digest('hex')}.json`), '{"version":1,"solved":[{"number":"x"}]}', { mode: 0o600 });
  assert.deepEqual(await progress.getMemberSolves('broken'), { solved: [], recent: [] });
  assert.equal((await readdir(directory)).length, 2, 'reading a profile never creates a record');
  await assert.rejects(progress.getMemberSolves('../x'), TypeError);
});
