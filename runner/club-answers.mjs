import { readFileSync, statSync } from 'node:fs';
import { ClubError, clubMemberId } from './club-store.mjs';

const ID = /^[a-z0-9][a-z0-9-]{0,79}$/;

/** answers.json of the server-only directory (docs/server-only-answers.md), written by scripts/gen-judge-answers.mjs: the reference answers the web build leaves out. */
export function loadJudgeAnswers(file) {
  const data = JSON.parse(readFileSync(file, 'utf8'));
  if (data?.version !== 1 || !data.answers || typeof data.answers !== 'object') throw new Error('Invalid judge answers');
  const answers = new Map();
  for (const [id, entry] of Object.entries(data.answers)) {
    if (!ID.test(id) || typeof entry?.explain !== 'string' || !entry.solution || typeof entry.solution !== 'object' ||
        !Object.keys(entry.solution).length || Object.values(entry.solution).some(code => typeof code !== 'string')) {
      throw new Error(`Invalid judge answer: ${id}`);
    }
    answers.set(id, { solution: { ...entry.solution }, explain: entry.explain });
  }
  return answers;
}

/** True when group or others can read or write the answers file (it should be root 0600). A missing file is not exposed. */
export function answersFileExposed(file) {
  try { return (statSync(file).mode & 0o077) !== 0; } catch { return false; }
}

/** The server-only bank may be absent or broken: report it once through onError and act as a bank with no answers. */
export function loadJudgeAnswersOrEmpty(file, onError) {
  try { return loadJudgeAnswers(file); } catch (error) { onError(error); return new Map(); }
}

/**
 * Members see a reference answer only after an admin publishes it; admins always can.
 * State: { version, published: [exercise id] }.
 */
export function createClubAnswers({ answers, store }) {
  const problemOf = body => {
    const id = body?.problem;
    if (typeof id !== 'string' || !ID.test(id) || !answers.has(id)) throw new ClubError(404, '답이 있는 문제를 찾을 수 없어요.');
    return id;
  };
  return {
    async handle(key, body, { canManage = false } = {}) {
      clubMemberId(key);
      switch (body?.action) {
        case 'answer-list': {
          const state = await store.read();
          return { published: state.published.filter(id => answers.has(id)), canManage };
        }
        case 'answer-get': {
          const id = problemOf(body);
          const published = (await store.read()).published.includes(id);
          if (!published && !canManage) throw new ClubError(403, '관리자가 답을 공개하면 볼 수 있어요.');
          const { solution, explain } = answers.get(id);
          return { problem: id, solution: { ...solution }, explain, published };
        }
        case 'answer-publish': {
          if (!canManage) throw new ClubError(403, '관리자만 답을 공개할 수 있어요.');
          const id = problemOf(body);
          if (typeof body.published !== 'boolean') throw new ClubError(400, '공개 여부를 확인해 주세요.');
          const published = await store.update(state => {
            const ids = new Set(state.published);
            if (body.published) ids.add(id); else ids.delete(id);
            state.published = [...ids].sort();
            return ids.has(id);
          });
          return { problem: id, published };
        }
        default:
          throw new ClubError(400, '지원하지 않는 요청이에요.');
      }
    },
  };
}
