import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createClubProblems } from '../club-problems.mjs';
import { createClubStore } from '../club-store.mjs';

const draft = () => ({
  title: '구간 더하기', statement: '두 수의 합을 출력하세요.',
  inputSpec: '정수 두 개', outputSpec: '합', difficultyTier: 7,
  topics: ['수학'], examples: [{ stdin: '1 2', expected: '3' }],
  tests: Array.from({ length: 5 }, (_, index) => ({
    stdin: `${index + 3} ${index + 4}`, expected: String(index * 2 + 7),
  })),
  reference: { lang: 'python', code: 'a,b=map(int,input().split());print(a+b)' },
  compare: 'tokens',
});

function fixture(store, bank = {}) {
  return createClubProblems({ store, numberedProblems: bank, now: () => 2_000 });
}

function memoryStore() {
  let state = { version: 1, proposals: [], nextNumber: 90_000 };
  let pending = Promise.resolve();
  return {
    read: async () => structuredClone(state),
    update(mutator) {
      const result = pending.then(() => {
        const next = structuredClone(state);
        const response = mutator(next);
        state = next;
        return response;
      });
      pending = result.catch(() => {});
      return result;
    },
    snapshot: () => structuredClone(state),
    replace: next => { state = structuredClone(next); },
  };
}

test('author drafts, submits, and the chair verifies before publishing a private case bank', async () => {
  const store = memoryStore(), bank = {};
  const problems = fixture(store, bank);
  const created = (await problems.handle('m:alice', { action: 'problem-save', draft: draft() })).proposal;
  assert.equal(created.revision, 0);
  assert.equal(created.status, 'draft');
  assert.equal(created.draft.tests.length, 5);
  assert.equal((await problems.handle('m:bob', { action: 'problem-list' })).proposals.length, 0);
  assert.equal((await problems.handle('m:chair', { action: 'problem-list' }, { canManage: true })).proposals.length, 0);
  await assert.rejects(problems.handle('m:bob', { action: 'problem-get', id: created.id }), /찾을 수 없어요/);
  await assert.rejects(problems.handle('m:chair', { action: 'problem-get', id: created.id }, { canManage: true }), /찾을 수 없어요/);
  await assert.rejects(problems.handle('m:alice', { action: 'problem-publish', id: created.id, revision: 0 }), /관리자만/);
  const pending = (await problems.handle('m:alice', { action: 'problem-submit', id: created.id, revision: 0 })).proposal;
  assert.equal(pending.status, 'pending');
  assert.equal(pending.revision, 1);
  assert.equal((await problems.handle('m:chair', { action: 'problem-list' }, { canManage: true })).proposals.length, 1);
  await assert.rejects(problems.handle('m:chair', { action: 'problem-publish', id: created.id, revision: 1 }, { canManage: true }), /검증/);
  const exact = await problems.verification('m:chair', created.id, { canManage: true });
  assert.equal(exact.problem.cases.length, 6);
  assert.equal(exact.lang, 'python');
  const verified = await problems.finishVerification('m:chair', created.id, exact.revision,
    { passed: 6, total: 6, solved: true }, { canManage: true });
  assert.equal(verified.verified, true);
  const published = (await problems.handle('m:chair',
    { action: 'problem-publish', id: created.id, revision: 1 }, { canManage: true })).proposal;
  assert.equal(published.number, 90_000);
  assert.equal(published.verified, true);
  assert.equal(bank[90_000].cases.length, 6);
  assert.deepEqual(bank[90_000].langs, ['c', 'cpp', 'java', 'python', 'javascript']);
  const catalog = (await problems.handle('m:bob', { action: 'problem-catalog' })).problems;
  assert.equal(catalog.length, 1);
  assert.equal(catalog[0].problem.id, 'club-problem-90000');
  assert.equal(catalog[0].problem.examples.length, 1);
  assert.deepEqual(catalog[0].problem.tests, []);
  assert.ok(!JSON.stringify(catalog).includes('3 4'));
  assert.ok(!JSON.stringify(catalog).includes('a,b=map'));
  assert.equal(store.snapshot().proposals[0].owner.length, 64);
});

test('verified author submission retains verification at the submitted revision', async () => {
  const bank = {};
  const service = fixture(memoryStore(), bank);
  const proposal = (await service.handle('m:alice', { action: 'problem-save', draft: draft() })).proposal;
  await service.finishVerification('m:alice', proposal.id, 0, { passed: 6, total: 6, solved: true });
  const submitted = (await service.handle('m:alice', { action: 'problem-submit', id: proposal.id, revision: 0 })).proposal;
  assert.equal(submitted.revision, 1);
  assert.equal(submitted.verified, true);
  const published = (await service.handle('m:chair',
    { action: 'problem-publish', id: proposal.id, revision: 1 }, { canManage: true })).proposal;
  assert.equal(published.number, 90_000);
  assert.equal(bank[90_000].cases.length, 6);
});

test('changes invalidate verification and stale revision cannot replace or publish', async () => {
  const service = fixture(memoryStore());
  const original = (await service.handle('m:alice', { action: 'problem-save', draft: draft() })).proposal;
  const revision = (await service.verification('m:alice', original.id)).revision;
  await service.finishVerification('m:alice', original.id, revision, { passed: 6, total: 6, solved: true });
  const edit = (await service.handle('m:alice', { action: 'problem-save', id: original.id,
    revision: 0, draft: { ...draft(), title: '새 제목' } })).proposal;
  assert.equal(edit.verified, false);
  await assert.rejects(service.finishVerification('m:alice', original.id, revision,
    { passed: 6, total: 6, solved: true }), /새로고침/);
  await assert.rejects(service.handle('m:alice', { action: 'problem-submit', id: original.id, revision: 0 }), /새로고침/);
  const pending = (await service.handle('m:alice', { action: 'problem-submit', id: original.id, revision: 1 })).proposal;
  assert.equal(pending.revision, 2);
  const returned = (await service.handle('m:chair', { action: 'problem-return', id: original.id,
    revision: pending.revision, note: '테스트를 확인해 주세요.' }, { canManage: true })).proposal;
  assert.equal(returned.status, 'changes');
  assert.equal(returned.note, '테스트를 확인해 주세요.');
  assert.equal((await service.handle('m:alice', { action: 'problem-get', id: original.id })).proposal.status, 'changes');
});

test('draft validation bounds private cases and disallows duplicate inputs', async () => {
  const service = fixture(memoryStore());
  const attempt = value => service.handle('m:alice', { action: 'problem-save', draft: value });
  await assert.rejects(attempt({ ...draft(), tests: [] }), /예제/);
  await assert.rejects(attempt({ ...draft(), tests: [...draft().tests, ...draft().tests] }), /예제/);
  await assert.rejects(attempt({ ...draft(), tests: [{ stdin: '1 2', expected: 'wrong' }, ...draft().tests.slice(1)] }), /중복/);
  await assert.rejects(attempt({ ...draft(), examples: [{ stdin: 'x'.repeat(16_385), expected: '' }] }), /크기/);
  await assert.rejects(attempt({ ...draft(), examples: [{ stdin: '1 2', expected: 'x'.repeat(8_193) }] }), /크기/);
  await assert.rejects(attempt({ ...draft(), reference: { lang: 'python', code: 'x'.repeat(65_537) } }), /제목/);
});

test('published problem and monotonically assigned number survive restart', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'club-problem-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const config = { directory, filename: 'problems.json', initial: () => ({ version: 1, proposals: [], nextNumber: 90_000 }) };
  let bank = {};
  const first = fixture(createClubStore(config), bank);
  const created = (await first.handle('m:chair', { action: 'problem-save', draft: draft() }, { canManage: true })).proposal;
  await first.finishVerification('m:chair', created.id, 0, { passed: 6, total: 6, solved: true }, { canManage: true });
  await first.handle('m:chair', { action: 'problem-publish', id: created.id, revision: 0 }, { canManage: true });
  bank = {};
  const second = fixture(createClubStore(config), bank);
  await second.hydrate();
  assert.equal(bank[90_000].cases.length, 6);
  const next = (await second.handle('m:chair', { action: 'problem-save', draft: { ...draft(), title: '두 번째 문제' } },
    { canManage: true })).proposal;
  await second.finishVerification('m:chair', next.id, 0, { passed: 6, total: 6, solved: true }, { canManage: true });
  const published = (await second.handle('m:chair',
    { action: 'problem-publish', id: next.id, revision: 0 }, { canManage: true })).proposal;
  assert.equal(published.number, 90_001);
  assert.equal(bank[90_001].cases.length, 6);
});

test('failed reference grading blocks publication and concurrent publish uses one number', async () => {
  const store = memoryStore(), bank = {};
  const service = fixture(store, bank);
  const created = (await service.handle('m:chair', { action: 'problem-save', draft: draft() }, { canManage: true })).proposal;
  await service.finishVerification('m:chair', created.id, 0, { passed: 5, total: 6, solved: false }, { canManage: true });
  await assert.rejects(service.handle('m:chair',
    { action: 'problem-publish', id: created.id, revision: 0 }, { canManage: true }), /검증/);
  await service.finishVerification('m:chair', created.id, 0, { passed: 6, total: 6, solved: true }, { canManage: true });
  const results = await Promise.allSettled(Array.from({ length: 2 }, () => service.handle('m:chair',
    { action: 'problem-publish', id: created.id, revision: 0 }, { canManage: true })));
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter(result => result.status === 'rejected').length, 1);
  assert.equal(store.snapshot().nextNumber, 90_001);
  assert.deepEqual(Object.keys(bank), ['90000']);
});

test('an admin saving another member\'s pending proposal keeps it pending and can still publish it', async () => {
  const store = memoryStore();
  const problems = fixture(store);
  const created = (await problems.handle('m:alice', { action: 'problem-save', draft: draft() })).proposal;
  const submitted = (await problems.handle('m:alice', { action: 'problem-submit', id: created.id, revision: created.revision })).proposal;
  const edited = (await problems.handle('m:chair', { action: 'problem-save', id: submitted.id, revision: submitted.revision,
    draft: { ...draft(), title: '고친 제목' } }, { canManage: true })).proposal;
  assert.equal(edited.status, 'pending');
  assert.equal(edited.owned, false);
  assert.equal((await problems.handle('m:chair', { action: 'problem-get', id: edited.id }, { canManage: true })).proposal.draft.title, '고친 제목');
  assert.equal((await problems.handle('m:chair', { action: 'problem-list' }, { canManage: true })).proposals.length, 1);
  const { id, revision } = await problems.verification('m:chair', edited.id, { canManage: true });
  await problems.finishVerification('m:chair', id, revision, { passed: 6, total: 6, solved: true }, { canManage: true });
  const published = (await problems.handle('m:chair', { action: 'problem-publish', id, revision }, { canManage: true })).proposal;
  assert.equal(published.status, 'published');
});

test('one member cannot fill the shared store: per-member cap, owner delete, admin cleanup', async () => {
  const store = memoryStore();
  const problems = fixture(store);
  const ids = [];
  for (let i = 0; i < 20; i++) {
    const d = draft();
    d.title = `문제 ${i}`;
    ids.push((await problems.handle('m:alice', { action: 'problem-save', draft: d })).proposal.id);
  }
  await assert.rejects(problems.handle('m:alice', { action: 'problem-save', draft: draft() }), /20개까지/);
  // another member is not locked out
  await problems.handle('m:bob', { action: 'problem-save', draft: draft() });
  // others cannot delete; owner can, freeing a slot
  await assert.rejects(problems.handle('m:bob', { action: 'problem-delete', id: ids[0], revision: 0 }), /찾을 수 없어요/);
  await problems.handle('m:alice', { action: 'problem-delete', id: ids[0], revision: 0 });
  await problems.handle('m:alice', { action: 'problem-save', draft: draft() });
  // byte cap: a draft near the 64 KiB code limit hits the total cap before the count cap
  const big = () => ({ ...draft(), reference: { lang: 'python', code: `#${'x'.repeat(60_000)}` } });
  for (let i = 0; i < 17; i++) await problems.handle('m:carol', { action: 'problem-save', draft: big() });
  await assert.rejects(problems.handle('m:carol', { action: 'problem-save', draft: big() }), /총 용량/);
  // admin cleanup removes stale drafts only, and only for admins
  await assert.rejects(problems.handle('m:alice', { action: 'problem-cleanup', olderThanDays: 0 }), /관리자만/);
  await assert.rejects(problems.handle('m:chair', { action: 'problem-cleanup', olderThanDays: 0 }, { canManage: true }), /기간/);
  const before = store.snapshot().proposals.length;
  const done = await problems.handle('m:chair', { action: 'problem-cleanup', olderThanDays: 1 }, { canManage: true });
  assert.equal(done.removed, 0);
  assert.equal(store.snapshot().proposals.length, before);
});

test('a pending proposal cannot be deleted by its owner; admin can delete it; published never', async () => {
  const store = memoryStore();
  const problems = fixture(store);
  const { id } = (await problems.handle('m:alice', { action: 'problem-save', draft: draft() })).proposal;
  await problems.handle('m:alice', { action: 'problem-submit', id, revision: 0 });
  await assert.rejects(problems.handle('m:alice', { action: 'problem-delete', id, revision: 1 }), /검토 중/);
  await problems.handle('m:chair', { action: 'problem-delete', id, revision: 1 }, { canManage: true });
  assert.equal(store.snapshot().proposals.length, 0);
});

const DAY = 86_400_000;
function clocked(store) {
  let t = 0;
  const problems = createClubProblems({ store, numberedProblems: {}, now: () => t });
  return { problems, at: value => { t = value; } };
}

test('cleanup removes only stale drafts, leaving pending, changes, recent and published proposals', async () => {
  const store = memoryStore();
  const { problems, at } = clocked(store);
  at(0);
  const staleDraft = (await problems.handle('m:alice', { action: 'problem-save', draft: draft() })).proposal.id;
  const stalePending = (await problems.handle('m:bob', { action: 'problem-save', draft: draft() })).proposal.id;
  await problems.handle('m:bob', { action: 'problem-submit', id: stalePending, revision: 0 });
  const changes = (await problems.handle('m:carol', { action: 'problem-save', draft: draft() })).proposal.id;
  await problems.handle('m:carol', { action: 'problem-submit', id: changes, revision: 0 });
  await problems.handle('m:chair', { action: 'problem-return', id: changes, revision: 1, note: '고쳐 주세요' }, { canManage: true });
  const published = (await problems.handle('m:dave', { action: 'problem-save', draft: draft() })).proposal.id;
  const state = store.snapshot();
  state.proposals.find(item => item.id === published).status = 'published';
  state.proposals.find(item => item.id === published).number = 90_000;
  store.replace(state);
  at(40 * DAY);
  const recent = (await problems.handle('m:erin', { action: 'problem-save', draft: draft() })).proposal.id;
  const done = await problems.handle('m:chair', { action: 'problem-cleanup', olderThanDays: 30 }, { canManage: true });
  assert.equal(done.removed, 1);
  const left = store.snapshot().proposals.map(item => item.id);
  assert.equal(left.includes(staleDraft), false);
  for (const id of [stalePending, changes, published, recent]) assert.equal(left.includes(id), true);
});

test('update path enforces the owner byte quota, also for an admin editing someone else, and delete frees it', async () => {
  const store = memoryStore();
  const problems = fixture(store);
  const big = { ...draft(), reference: { lang: 'python', code: `#${'x'.repeat(60_000)}` } };
  const ids = [];
  for (let i = 0; i < 18; i++) ids.push((await problems.handle('m:alice', { action: 'problem-save', draft: draft() })).proposal.id);
  for (let i = 0; i < 17; i++) {
    await problems.handle('m:alice', { action: 'problem-save', id: ids[i], revision: 0, draft: big });
  }
  // the 18th would push alice past the byte cap
  await assert.rejects(problems.handle('m:alice', { action: 'problem-save', id: ids[17], revision: 0, draft: big }), /총 용량/);
  // an admin editing alice's submitted proposal is measured against alice's total, not the admin's own (empty) total
  await problems.handle('m:alice', { action: 'problem-submit', id: ids[17], revision: 0 });
  await assert.rejects(problems.handle('m:chair', { action: 'problem-save', id: ids[17], revision: 1, draft: big }, { canManage: true }), /총 용량/);
  // deleting one of alice's big drafts gives the room back
  await problems.handle('m:alice', { action: 'problem-delete', id: ids[0], revision: 1 });
  const edited = await problems.handle('m:chair', { action: 'problem-save', id: ids[17], revision: 1, draft: big }, { canManage: true });
  assert.equal(edited.proposal.status, 'pending');
  // count cap on create: 17 open after the delete; three more small ones reach 20, the next is refused
  for (let i = 0; i < 3; i++) await problems.handle('m:alice', { action: 'problem-save', draft: draft() });
  await assert.rejects(problems.handle('m:alice', { action: 'problem-save', draft: draft() }), /20개까지/);
});

test('delete permissions: published 409, someone else\'s draft and pending 404 for members', async () => {
  const store = memoryStore();
  const problems = fixture(store);
  const draftId = (await problems.handle('m:alice', { action: 'problem-save', draft: draft() })).proposal.id;
  const pendingId = (await problems.handle('m:alice', { action: 'problem-save', draft: draft() })).proposal.id;
  await problems.handle('m:alice', { action: 'problem-submit', id: pendingId, revision: 0 });
  const publishedId = (await problems.handle('m:alice', { action: 'problem-save', draft: draft() })).proposal.id;
  const state = store.snapshot();
  Object.assign(state.proposals.find(item => item.id === publishedId), { status: 'published', number: 90_000 });
  store.replace(state);
  await assert.rejects(problems.handle('m:alice', { action: 'problem-delete', id: publishedId, revision: 0 }), error => error.status === 409);
  await assert.rejects(problems.handle('m:chair', { action: 'problem-delete', id: publishedId, revision: 0 }, { canManage: true }), error => error.status === 409);
  await assert.rejects(problems.handle('m:bob', { action: 'problem-delete', id: draftId, revision: 0 }), error => error.status === 404);
  await assert.rejects(problems.handle('m:bob', { action: 'problem-delete', id: pendingId, revision: 1 }), error => error.status === 404);
  await assert.rejects(problems.handle('m:chair', { action: 'problem-delete', id: draftId, revision: 0 }, { canManage: true }), error => error.status === 404);
  // an admin's own pending proposal can be deleted by the admin
  const mine = (await problems.handle('m:chair', { action: 'problem-save', draft: draft() }, { canManage: true })).proposal.id;
  await problems.handle('m:chair', { action: 'problem-submit', id: mine, revision: 0 }, { canManage: true });
  await problems.handle('m:chair', { action: 'problem-delete', id: mine, revision: 1 }, { canManage: true });
  assert.equal(store.snapshot().proposals.some(item => item.id === mine), false);
});

test('delete and shrinking edits: a stale revision cannot delete, and an oversized draft may shrink', async () => {
  const store = memoryStore();
  const problems = fixture(store);
  const { id } = (await problems.handle('m:alice', { action: 'problem-save', draft: draft() })).proposal;
  await problems.handle('m:alice', { action: 'problem-save', id, revision: 0, draft: { ...draft(), title: '고침' } });
  await assert.rejects(problems.handle('m:alice', { action: 'problem-delete', id, revision: 0 }), error => error.status === 409);
  assert.equal(store.snapshot().proposals.length, 1);
  await problems.handle('m:alice', { action: 'problem-delete', id, revision: 1 });
  assert.equal(store.snapshot().proposals.length, 0);

  // drafts stored before the byte cap existed (over 1 MiB in total) can still be edited when the edit does not grow them
  const huge = (await problems.handle('m:bob', { action: 'problem-save', draft: draft() })).proposal.id;
  const other = (await problems.handle('m:bob', { action: 'problem-save', draft: draft() })).proposal.id;
  const state = store.snapshot();
  state.proposals.find(item => item.id === huge).draft.statement = 'x'.repeat(1_100_000);
  store.replace(state);
  await problems.handle('m:bob', { action: 'problem-save', id: other, revision: 0, draft: draft() });
  await assert.rejects(problems.handle('m:bob', { action: 'problem-save', id: other, revision: 1, draft: { ...draft(), statement: 'y'.repeat(5_000) } }), /총 용량/);
  await problems.handle('m:bob', { action: 'problem-save', id: huge, revision: 0, draft: draft() });
});

test('curated problems use the judge without exposing private cases or changing the proposal sequence', async () => {
  const { reference, ...problem } = draft();
  const row = { number: 80_000, hints: ['힌트'], ...problem, constraints: '두 정수는 양수입니다.',
    examples: [{ ...problem.examples[0], explain: '1과 2를 더하면 3입니다.' }] };
  const numberedProblems = {};
  const store = memoryStore();
  const service = createClubProblems({ store, numberedProblems, catalog: [row] });
  await service.hydrate();
  const { problems } = await service.handle('m:alice', { action: 'problem-catalog' });
  assert.equal(problems.length, 1);
  assert.equal(problems[0].number, row.number);
  assert.deepEqual(problems[0].problem.hints, row.hints);
  assert.deepEqual(problems[0].problem.tests, []);
  assert.equal(problems[0].problem.constraints, row.constraints);
  assert.deepEqual(problems[0].problem.examples, row.examples);
  assert.deepEqual(numberedProblems[row.number].cases, [...problem.examples, ...row.tests]);
  assert.throws(() => createClubProblems({ store, numberedProblems: {}, catalog: [{ ...row, constraints: 3 }] }));
  assert.equal(store.snapshot().nextNumber, 90_000);
  assert.throws(() => createClubProblems({ store, numberedProblems: {}, catalog: [row, row] }));
  assert.throws(() => createClubProblems({ store, numberedProblems: {}, catalog: [{ ...row, number: 90_000 }] }));
  assert.throws(() => createClubProblems({ store, numberedProblems: {}, catalog: [{ ...row, reference }] }));
  await assert.rejects(service.handle('m:alice', { action: 'problem-save', draft: problem }));
});
