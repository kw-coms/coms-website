import { randomUUID } from 'node:crypto';
import { ClubError, clubMemberId } from './club-store.mjs';
import { validGeneration, validMemberName, validProfileId } from './judge-progress.mjs';

const MAX_PER_PROBLEM = 500;
const MAX_PER_MEMBER_PER_PROBLEM = 20;
const MAX_LENGTH = 1000;
const BURST = 5;
const BURST_MS = 60_000;
const CONTROL = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/;
const COMMENT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Solver-only comments ("후기"), shared by the algorithm and CTF pages through one response shape.
 * State: { version, comments: [{ id, problemNumber, member, name, content, at }], recentPosts?: [{ member, at }] }.
 * recentPosts outlives deletion, so deleting a comment does not reset the post-rate limit.
 */
export function createClubComments({ store, numberedProblems, judgeProgress, now = Date.now }) {
  const requireProblem = number => {
    if (!Number.isSafeInteger(number) || number < 1 || !Object.hasOwn(numberedProblems, number)) {
      throw new ClubError(400, '문제 번호를 확인해 주세요.');
    }
  };
  const view = (entry, member) => ({
    id: entry.id, name: entry.name ?? null, content: entry.content, at: entry.at, mine: entry.member === member,
    profileId: entry.profileId ?? null, generation: entry.generation ?? null,
  });
  const listView = (state, number, member, allowed) => {
    const all = state.comments.filter(entry => entry.problemNumber === number).sort((a, b) => a.at - b.at);
    return { canView: allowed, canPost: allowed, total: all.length,
      comments: allowed ? all.map(entry => view(entry, member)) : [] };
  };
  const mayAccess = async (key, number, canManage) =>
    canManage || (await judgeProgress.get(key)).solved.includes(number);

  const known = new Map();
  return {
    /** Comments written before profile ids were kept get the author's id and 기수 the next time they use the club pages. */
    async remember(key, name, generation, profileId) {
      const identity = `${name}\0${generation ?? ''}\0${profileId ?? ''}`;
      if (!validMemberName(name) || known.get(key) === identity) return;
      const member = clubMemberId(key);
      await store.update(state => {
        for (const entry of state.comments) {
          if (entry.member !== member || entry.name === undefined) continue;
          delete entry.studentId;
          if (validProfileId(profileId)) entry.profileId = profileId; else delete entry.profileId;
          if (validGeneration(generation)) entry.generation = generation; else delete entry.generation;
        }
      });
      known.set(key, identity);
    },
    async handle(key, body, { canManage = false, displayName = null, generation = null, profileId = null } = {}) {
      const member = clubMemberId(key);
      requireProblem(body?.problemNumber);
      const number = body.problemNumber;
      switch (body.action) {
        case 'comment-list':
          return listView(await store.read(), number, member, await mayAccess(key, number, canManage));
        case 'comment-post': {
          const content = typeof body.content === 'string' ? body.content.trim() : '';
          if (!content || content.length > MAX_LENGTH || CONTROL.test(content)) {
            throw new ClubError(400, '후기는 1자 이상 1000자 이하로, 제어 문자 없이 적어 주세요.');
          }
          if (!await mayAccess(key, number, canManage)) throw new ClubError(403, '이 문제를 해결한 회원만 후기를 남길 수 있어요.');
          return store.update(state => {
            const at = now();
            const recent = (state.recentPosts ??= []).filter(post => at - post.at < BURST_MS);
            if (recent.filter(post => post.member === member).length >= BURST) {
              throw new ClubError(429, '후기를 너무 빨리 남기고 있어요. 잠시 후 다시 시도해 주세요.');
            }
            state.recentPosts = recent;
            const live = state.comments.filter(item => item.problemNumber === number);
            if (live.length >= MAX_PER_PROBLEM) throw new ClubError(409, '이 문제의 후기가 가득 찼어요. 관리자에게 문의해 주세요.');
            if (live.filter(item => item.member === member).length >= MAX_PER_MEMBER_PER_PROBLEM) {
              throw new ClubError(409, '한 문제에는 후기를 20개까지 남길 수 있어요. 이전 후기를 지우고 다시 남겨 주세요.');
            }
            const entry = { id: randomUUID(), problemNumber: number, member, content, at,
              ...(validMemberName(displayName) ? { name: displayName } : {}),
              // An entry without a name stays anonymous: no id, no 기수 to find the member by.
              ...(validMemberName(displayName) && validProfileId(profileId) ? { profileId } : {}),
              ...(validMemberName(displayName) && validGeneration(generation) ? { generation } : {}) };
            state.comments.push(entry);
            recent.push({ member, at });
            return view(entry, member);
          });
        }
        case 'comment-delete': {
          if (typeof body.id !== 'string' || !COMMENT_ID.test(body.id)) throw new ClubError(400, '삭제할 후기를 확인해 주세요.');
          return store.update(state => {
            const index = state.comments.findIndex(entry => entry.id === body.id && entry.problemNumber === number);
            if (index < 0) throw new ClubError(404, '후기를 찾을 수 없어요.');
            if (state.comments[index].member !== member && !canManage) throw new ClubError(403, '내 후기만 지울 수 있어요.');
            state.comments.splice(index, 1);
            return { deleted: true };
          });
        }
        default:
          throw new ClubError(400, '지원하지 않는 요청이에요.');
      }
    },
  };
}
