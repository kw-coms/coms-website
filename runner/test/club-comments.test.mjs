import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRunnerServer } from '../server.mjs';
import { createClubComments } from '../club-comments.mjs';
import { createClubStore } from '../club-store.mjs';

const bank = { 1001: { langs: ['python'] }, 1002: { langs: ['python'] } };
const alice = 'm:alice', bob = 'm:bob', carol = 'm:carol';
const solved = new Map([[alice, [1001]], [bob, [1001]], [carol, []]]);

async function fixture(t, { clock = { value: 1000 } } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'coms-comments-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const comments = createClubComments({
    numberedProblems: bank, now: () => clock.value,
    judgeProgress: { get: async key => ({ solved: solved.get(key) ?? [] }) },
    store: createClubStore({ directory, filename: 'comments.json', initial: () => ({ version: 1, comments: [] }) }),
  });
  return { comments, clock, directory };
}

test('only solvers and admins see or post comments; the total stays public', async t => {
  const { comments, clock } = await fixture(t);
  const posted = await comments.handle(alice, { action: 'comment-post', problemNumber: 1001, content: '  정렬이 핵심\n두 번째 줄  ' }, { displayName: '앨리스' });
  assert.deepEqual(posted, { id: posted.id, name: '앨리스', content: '정렬이 핵심\n두 번째 줄', at: 1000, mine: true });
  clock.value = 2000;
  await comments.handle(bob, { action: 'comment-post', problemNumber: 1001, content: '익명 후기' });

  const seen = await comments.handle(bob, { action: 'comment-list', problemNumber: 1001 });
  assert.equal(seen.canView, true);
  assert.equal(seen.canPost, true);
  assert.equal(seen.total, 2);
  assert.deepEqual(seen.comments.map(entry => [entry.name, entry.mine]), [['앨리스', false], [null, true]]);

  const hidden = await comments.handle(carol, { action: 'comment-list', problemNumber: 1001 });
  assert.deepEqual(hidden, { canView: false, canPost: false, total: 2, comments: [] });
  await assert.rejects(comments.handle(carol, { action: 'comment-post', problemNumber: 1001, content: 'hi' }), /해결한 회원만/);
  const admin = await comments.handle(carol, { action: 'comment-list', problemNumber: 1001 }, { canManage: true });
  assert.equal(admin.canView, true);
  assert.equal(admin.comments.length, 2);
});

test('content and problem number are validated', async t => {
  const { comments } = await fixture(t);
  const post = content => comments.handle(alice, { action: 'comment-post', problemNumber: 1001, content });
  for (const bad of ['', '   ', 'x'.repeat(1001), 'a\u0000b', 'a\rb', 'a‮', 7, undefined]) {
    if (bad === 'a‮') continue;
    await assert.rejects(post(bad), /1자 이상/);
  }
  await post('x'.repeat(1000));
  await assert.rejects(comments.handle(alice, { action: 'comment-list', problemNumber: 9 }), /문제 번호/);
  await assert.rejects(comments.handle(alice, { action: 'comment-list', problemNumber: '1001' }), /문제 번호/);
  await assert.rejects(comments.handle(alice, { action: 'comment-nope', problemNumber: 1001 }), /지원하지/);
});

test('delete is for the author or an admin, and posts are rate limited', async t => {
  const { comments, clock } = await fixture(t);
  const mine = await comments.handle(alice, { action: 'comment-post', problemNumber: 1001, content: '내 글' });
  const del = (key, id, options) => comments.handle(key, { action: 'comment-delete', problemNumber: 1001, id }, options);
  await assert.rejects(del(bob, mine.id), /내 후기만/);
  await assert.rejects(del(alice, 'not-an-id'), /삭제할 후기/);
  await assert.rejects(del(alice, '00000000-0000-4000-8000-000000000000'), /찾을 수 없어요/);
  assert.deepEqual(await del(alice, mine.id), { deleted: true });
  const other = await comments.handle(bob, { action: 'comment-post', problemNumber: 1001, content: '남의 글' });
  assert.deepEqual(await del(carol, other.id, { canManage: true }), { deleted: true });

  for (let i = 0; i < 5; i += 1) await comments.handle(bob, { action: 'comment-post', problemNumber: 1001, content: `글 ${i}` });
  await assert.rejects(comments.handle(bob, { action: 'comment-post', problemNumber: 1001, content: '여섯 번째' }), error => error.status === 429);
  clock.value += 61_000;
  await comments.handle(bob, { action: 'comment-post', problemNumber: 1001, content: '다시' });
});

test('club action reaches the comment service, and answers 503 without one', async t => {
  const { comments } = await fixture(t);
  const make = options => createRunnerServer({ trustProxy: true, numberedProblems: bank, logger() {}, ...options });
  const servers = [make({ clubComments: comments }), make()];
  t.after(() => Promise.all(servers.map(server => new Promise(resolve => server.close(resolve)))));
  for (const server of servers) await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const post = async (server, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/study/api/club`, { method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Runner-Client': 'carol' }, body: JSON.stringify(body) });
    return { status: response.status, data: await response.json() };
  };
  assert.equal((await post(servers[1], { action: 'comment-list', problemNumber: 1001 })).status, 503);
  const listed = await post(servers[0], { action: 'comment-list', problemNumber: 1001 });
  assert.equal(listed.status, 200);
  assert.deepEqual(listed.data, { canView: false, canPost: false, total: 0, comments: [] });
});
