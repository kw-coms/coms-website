import { lstatSync, readFileSync } from 'node:fs';
import { ClubError, clubMemberId } from './club-store.mjs';

const ID = /^[a-z0-9][a-z0-9-]{0,79}$/;
// The languages an exercise answer can be in: the judge's five and the web parts.
const LANGUAGES = new Set(['c', 'cpp', 'java', 'python', 'javascript', 'html', 'css', 'js']);
const isPlainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;

/** answers.json of the server-only directory (docs/server-only-answers.md), written by scripts/gen-judge-answers.mjs: the reference answers the web build leaves out. */
export function loadJudgeAnswers(file) {
  const data = JSON.parse(readFileSync(file, 'utf8'));
  if (data?.version !== 1 || !isPlainObject(data.answers)) throw new Error('Invalid judge answers');
  const answers = new Map();
  for (const [id, entry] of Object.entries(data.answers)) {
    if (!ID.test(id) || !isPlainObject(entry) || typeof entry.explain !== 'string' || !isPlainObject(entry.solution) ||
        !Object.keys(entry.solution).length ||
        Object.entries(entry.solution).some(([lang, code]) => !LANGUAGES.has(lang) || typeof code !== 'string' || !code.trim())) {
      throw new Error(`Invalid judge answer: ${id}`);
    }
    answers.set(id, { solution: { ...entry.solution }, explain: entry.explain });
  }
  return answers;
}

/**
 * Why the answers file must not be loaded, or null. A job runs as another uid in this container, so the file has to be
 * a regular file (not a symlink or directory) owned by root with no group or other permission bits.
 */
export function answersFileProblem(file, { expectedUid = 0 } = {}) {
  let info;
  try { info = lstatSync(file); } catch (error) { return error?.code === 'ENOENT' ? 'file is missing' : 'file cannot be inspected'; }
  if (!info.isFile()) return info.isSymbolicLink() ? 'path is a symbolic link' : 'path is not a regular file';
  if (info.uid !== expectedUid) return `file is owned by uid ${info.uid}, not ${expectedUid}`;
  if (info.mode & 0o077) return `file mode is ${(info.mode & 0o777).toString(8)}, group and others must have no access`;
  return null;
}

/** The server-only bank may be absent, unsafe or broken: report it once through onError (reason only, never content) and act as a bank with no answers. */
export function loadJudgeAnswersOrEmpty(file, onError, options) {
  const problem = answersFileProblem(file, options);
  if (problem) { onError(new Error(`answers file not loaded: ${problem}`)); return new Map(); }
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
