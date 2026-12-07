import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, open, readFile, readdir, rename, unlink } from 'node:fs/promises';
import { join } from 'node:path';

const DAY_MS = 86_400_000;
const KST_OFFSET_MS = 9 * 3_600_000;
const pending = new Map();
const MAX_SUBMISSIONS = 200;
const VERDICTS = new Set(['accepted', 'wrong', 'timeout', 'runtime', 'truncated', 'compile']);
const CONTEXTS = new Set(['practice', 'battle', 'tournament']);

function validDetail(detail) {
  return detail && typeof detail === 'object' && !Array.isArray(detail) &&
    typeof detail.lang === 'string' && /^[a-z0-9+#-]{1,16}$/.test(detail.lang) &&
    VERDICTS.has(detail.verdict) && CONTEXTS.has(detail.context) &&
    Number.isSafeInteger(detail.passed) && detail.passed >= 0 &&
    Number.isSafeInteger(detail.total) && detail.total >= detail.passed &&
    typeof detail.timeMs === 'number' && Number.isFinite(detail.timeMs) && detail.timeMs >= 0 &&
    Number.isSafeInteger(Math.round(detail.timeMs));
}

function validSubmission(entry) {
  return validDetail(entry) && Number.isSafeInteger(entry.timeMs) &&
    typeof entry.id === 'string' && /^[0-9a-f]{12}$/.test(entry.id) &&
    Number.isSafeInteger(entry.number) && entry.number >= 1 &&
    Number.isSafeInteger(entry.at) && entry.at >= 0;
}

function memberFile(directory, key) {
  if (typeof key !== 'string' || !/^m:[A-Za-z0-9_-]{1,64}$/.test(key)) {
    throw new TypeError('An authenticated member key is required');
  }
  return join(directory, `${createHash('sha256').update(key).digest('hex')}.json`);
}

function validateRecord(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || value.version !== 1 || !Array.isArray(value.solved)) {
    throw new Error('Invalid judge progress record');
  }
  const seen = new Set();
  for (const entry of value.solved) {
    if (!entry || typeof entry !== 'object' || !Number.isSafeInteger(entry.number) || entry.number < 1 ||
        !Number.isSafeInteger(entry.day) || entry.day < 0 || seen.has(entry.number)) {
      throw new Error('Invalid judge progress record');
    }
    seen.add(entry.number);
  }
  if (value.attempts !== undefined) {
    if (!Array.isArray(value.attempts)) throw new Error('Invalid judge progress record');
    const attemptNumbers = new Set();
    for (const entry of value.attempts) {
      if (!entry || !Number.isSafeInteger(entry.number) || entry.number < 1 ||
          !Number.isSafeInteger(entry.accepted) || entry.accepted < 0 ||
          !Number.isSafeInteger(entry.wrong) || entry.wrong < 0 || attemptNumbers.has(entry.number)) {
        throw new Error('Invalid judge progress record');
      }
      attemptNumbers.add(entry.number);
    }
  }
  // The submission log is a convenience: a damaged entry is dropped instead of costing the member their solved list.
  if (value.submissions !== undefined) {
    value.submissions = Array.isArray(value.submissions) ? value.submissions.filter(validSubmission) : [];
  }
  return value;
}

async function readRecord(file) {
  try { return validateRecord(JSON.parse(await readFile(file, 'utf8'))); }
  catch (error) {
    if (error.code === 'ENOENT') return { version: 1, solved: [] };
    throw error;
  }
}

function summary(record, day) {
  const days = new Set(record.solved.map(entry => entry.day));
  let cursor = days.has(day) ? day : day - 1;
  let streak = 0;
  while (days.has(cursor)) { streak++; cursor--; }
  return {
    solved: record.solved.map(entry => entry.number).sort((a, b) => a - b),
    solvedToday: record.solved.filter(entry => entry.day === day).length,
    streak,
  };
}

async function writeRecord(file, record) {
  const temporary = `${file}.${randomUUID()}.tmp`;
  let handle;
  try {
    handle = await open(temporary, 'wx', 0o600);
    await handle.writeFile(JSON.stringify(record));
    await handle.sync();
    await handle.close();
    handle = null;
    await rename(temporary, file);
  } catch (error) {
    await handle?.close();
    await unlink(temporary).catch(cleanupError => { if (cleanupError.code !== 'ENOENT') throw cleanupError; });
    throw error;
  }
}

export function createJudgeProgress({ directory, now = Date.now }) {
  if (typeof directory !== 'string' || !directory) throw new TypeError('Progress directory is required');
  const dayNow = () => {
    const time = now();
    if (!Number.isFinite(time) || time < 0) throw new RangeError('Invalid current time');
    return Math.floor((time + KST_OFFSET_MS) / DAY_MS);
  };
  const ensureDirectory = async () => {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const directoryStat = await lstat(directory);
    if (!directoryStat.isDirectory() || directoryStat.mode & 0o077) throw new Error('Judge progress directory must be private');
  };
  return {
    async get(key) {
      const file = memberFile(directory, key);
      await pending.get(file);
      await ensureDirectory();
      return summary(await readRecord(file), dayNow());
    },
    async recordSolved(key, number) {
      return this.recordAttempt(key, number, true);
    },
    async recordAttempt(key, number, solved, detail) {
      const file = memberFile(directory, key);
      if (!Number.isSafeInteger(number) || number < 1) throw new TypeError('A positive problem number is required');
      if (typeof solved !== 'boolean') throw new TypeError('A grading result is required');
      if (detail !== undefined && !validDetail(detail)) throw new TypeError('Invalid submission detail');
      const previous = pending.get(file) ?? Promise.resolve();
      const work = previous.then(async () => {
        await ensureDirectory();
        const record = await readRecord(file);
        const day = dayNow();
        if (solved && !record.solved.some(entry => entry.number === number)) {
          record.solved.push({ number, day });
        }
        const attempt = (record.attempts ??= []).find(entry => entry.number === number);
        if (attempt) {
          const field = solved ? 'accepted' : 'wrong';
          if (!Number.isSafeInteger(attempt[field] + 1)) throw new Error('Judge attempt count exceeded safe range');
          attempt[field]++;
        }
        else record.attempts.push({ number, accepted: Number(solved), wrong: Number(!solved) });
        if (detail) {
          const { lang, verdict, passed, total, timeMs, context } = detail;
          (record.submissions ??= []).push({
            id: randomUUID().replaceAll('-', '').slice(0, 12), number, lang, verdict, passed, total,
            timeMs: Math.round(timeMs), context, at: now(),
          });
          if (record.submissions.length > MAX_SUBMISSIONS) record.submissions.splice(0, record.submissions.length - MAX_SUBMISSIONS);
        }
        await writeRecord(file, record);
        return summary(record, day);
      });
      const settled = work.catch(() => {});
      pending.set(file, settled);
      try { return await work; }
      finally { if (pending.get(file) === settled) pending.delete(file); }
    },
    async getSubmissions(key, { number } = {}) {
      const file = memberFile(directory, key);
      await pending.get(file);
      await ensureDirectory();
      const { submissions = [] } = await readRecord(file);
      return submissions.filter(entry => number === undefined || entry.number === number).reverse();
    },
    async getStats() {
      await Promise.all(pending.values());
      await ensureDirectory();
      const stats = {};
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        if (!entry.isFile() || !/^[a-f0-9]{64}\.json$/.test(entry.name)) continue;
        const record = await readRecord(join(directory, entry.name));
        for (const { number } of record.solved) (stats[number] ??= { solved: 0, accepted: 0, wrong: 0 }).solved++;
        for (const { number, accepted, wrong } of record.attempts ?? []) {
          const value = stats[number] ??= { solved: 0, accepted: 0, wrong: 0 };
          value.accepted += accepted;
          value.wrong += wrong;
        }
      }
      return stats;
    },
  };
}
