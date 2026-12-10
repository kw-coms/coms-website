import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, open, readFile, readdir, rename, unlink } from 'node:fs/promises';
import { join } from 'node:path';

const DAY_MS = 86_400_000;
const KST_OFFSET_MS = 9 * 3_600_000;
const pending = new Map();
const MAX_SUBMISSIONS = 200;
const VERDICTS = new Set(['accepted', 'wrong', 'timeout', 'memory', 'runtime', 'truncated', 'compile']);
const CONTEXTS = new Set(['practice', 'battle', 'tournament']);
const MAX_SOLVERS = 100;
const MAX_RECENT = 10;

/** A member's display name as nginx forwards it; anything else is not stored. */
export function validMemberName(name) {
  return typeof name === 'string' && name.length <= 40 && name.trim() === name && /^[^\p{Cc}\p{Cf}]+$/u.test(name);
}

/** A member's generation ("60") as nginx forwards it; anything else is not stored. */
export function validGeneration(generation) {
  return typeof generation === 'string' && /^\d{1,3}$/.test(generation) && Number(generation) >= 1;
}

/** The member's public profile id (what a /members/ link uses): never the student id, which the runner does not keep. */
export function validProfileId(value) {
  return typeof value === 'string' && /^[abcdefghjkmnpqrstvwxyz][abcdefghjkmnpqrstvwxyz23456789]{9}$/.test(value);
}

/** Writes who the record belongs to (name, 기수, profile id for the profile link); true when something changed. */
function setIdentity(record, key, name, generation, profileId) {
  delete record.studentId;
  const next = { name, generation: validGeneration(generation) ? generation : undefined,
    profileId: validProfileId(profileId) ? profileId : undefined };
  let changed = false;
  for (const field of Object.keys(next)) {
    if (record[field] === next[field]) continue;
    changed = true;
    if (next[field] === undefined) delete record[field]; else record[field] = next[field];
  }
  return changed;
}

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
    // Solves recorded before solve times were kept only know their day.
    if (entry.at !== undefined && !(Number.isSafeInteger(entry.at) && entry.at >= 0)) delete entry.at;
    if (entry.context !== undefined && entry.context !== 'battle' && entry.context !== 'tournament') delete entry.context;
  }
  if (value.name !== undefined && !validMemberName(value.name)) delete value.name;
  if (value.generation !== undefined && !validGeneration(value.generation)) delete value.generation;
  delete value.studentId;
  if (value.profileId !== undefined && !validProfileId(value.profileId)) delete value.profileId;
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
      // Counters of battle/tournament attempts; a damaged pair is dropped and falls back to the submission log.
      if (!(Number.isSafeInteger(entry.contestAccepted) && entry.contestAccepted >= 0 &&
            Number.isSafeInteger(entry.contestWrong) && entry.contestWrong >= 0)) { delete entry.contestAccepted; delete entry.contestWrong; }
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

// A solve recorded before solves kept their context: its accepted submissions, when the log still has them, tell
// whether it was ever solved outside a battle or tournament.
// Battle and tournament attempts for one problem, counted from the (capped) submission log.
function contestFromLog(record, number) {
  const counts = { accepted: 0, wrong: 0 };
  for (const entry of record.submissions ?? []) {
    if (entry.number === number && entry.context !== 'practice') counts[entry.verdict === 'accepted' ? 'accepted' : 'wrong']++;
  }
  return counts;
}

function contestOnly(record, number) {
  const accepted = (record.submissions ?? []).filter(entry => entry.number === number && entry.verdict === 'accepted');
  return accepted.length > 0 && accepted.every(entry => entry.context !== 'practice');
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
  // One read-modify-write at a time per member file.
  const serialize = async (file, task) => {
    const work = (pending.get(file) ?? Promise.resolve()).then(task);
    const settled = work.catch(() => {});
    pending.set(file, settled);
    try { return await work; }
    finally { if (pending.get(file) === settled) pending.delete(file); }
  };
  // `skipDamaged`: a list other members see must not fail because one member's file is damaged.
  const readAll = async function* ({ skipDamaged = false } = {}) {
    await Promise.all(pending.values());
    await ensureDirectory();
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (!entry.isFile() || !/^[a-f0-9]{64}\.json$/.test(entry.name)) continue;
      let record;
      try { record = await readRecord(join(directory, entry.name)); }
      catch (error) { if (skipDamaged && (error instanceof SyntaxError || /^Invalid judge progress/.test(error.message))) continue; throw error; }
      yield record;
    }
  };
  const knownNames = new Map();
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
    /** `name` and `generation` (optional) are the member's current display name and 기수, kept for the solver list. */
    async recordAttempt(key, number, solved, detail, name, generation, profileId) {
      const file = memberFile(directory, key);
      if (!Number.isSafeInteger(number) || number < 1) throw new TypeError('A positive problem number is required');
      if (typeof solved !== 'boolean') throw new TypeError('A grading result is required');
      if (detail !== undefined && !validDetail(detail)) throw new TypeError('Invalid submission detail');
      return serialize(file, async () => {
        await ensureDirectory();
        const record = await readRecord(file);
        const day = dayNow();
        // A first solve in a battle or tournament stays off the solver list (it would show an opponent's progress
        // during the match) until the member also solves the problem in practice.
        const context = detail?.context ?? 'practice';
        const first = record.solved.find(entry => entry.number === number);
        if (solved && !first) record.solved.push({ number, day, at: now(), ...(context === 'practice' ? {} : { context }) });
        // Listed from now on: the time shown is the practice solve, not the earlier match.
        // An older contest-only solve (no time, only contest acceptances) counts from this practice solve as well.
        else if (solved && context === 'practice' && (first.context || (first.at === undefined && contestOnly(record, number)))) { delete first.context; first.at = now(); }
        if (validMemberName(name)) setIdentity(record, key, name, generation, profileId);
        const attempt = (record.attempts ??= []).find(entry => entry.number === number);
        // The log keeps only the last 200 submissions, so contest attempts are counted on the record itself.
        if (attempt && attempt.contestAccepted === undefined) {
          const seeded = contestFromLog(record, number);
          attempt.contestAccepted = seeded.accepted;
          attempt.contestWrong = seeded.wrong;
        }
        if (attempt) {
          const field = solved ? 'accepted' : 'wrong';
          if (!Number.isSafeInteger(attempt[field] + 1)) throw new Error('Judge attempt count exceeded safe range');
          attempt[field]++;
          if (context !== 'practice') attempt[solved ? 'contestAccepted' : 'contestWrong']++;
        }
        else {
          record.attempts.push({ number, accepted: Number(solved), wrong: Number(!solved),
            contestAccepted: context !== 'practice' ? Number(solved) : 0, contestWrong: context !== 'practice' ? Number(!solved) : 0 });
        }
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
    },
    /** Keeps the member's display name current, so solves from before names were stored get one. Never creates a record. */
    async rememberName(key, name, generation, profileId) {
      const file = memberFile(directory, key);
      const identity = `${name}\0${generation ?? ''}\0${profileId ?? ''}`;
      if (!validMemberName(name) || knownNames.get(key) === identity) return;
      await serialize(file, async () => {
        await ensureDirectory();
        const record = await readRecord(file);
        if (!record.solved.length && !record.attempts?.length) return;
        if (setIdentity(record, key, name, generation, profileId)) await writeRecord(file, record);
        knownNames.set(key, identity);
      });
    },
    /** Who solved `number` outside battles and tournaments, first solver first. A solve without a time counts from the start of its KST day. */
    async getSolvers(number) {
      const solvers = [];
      for await (const record of readAll({ skipDamaged: true })) {
        const entry = record.solved.find(solve => solve.number === number);
        if (!entry || entry.context || (entry.at === undefined && contestOnly(record, number))) continue;
        solvers.push({ name: record.name ?? null, ...(record.profileId ? { profileId: record.profileId } : {}), ...(record.generation ? { generation: record.generation } : {}), solvedAt: entry.at ?? entry.day * DAY_MS - KST_OFFSET_MS });
      }
      solvers.sort((a, b) => a.solvedAt - b.solvedAt || String(a.name).localeCompare(String(b.name), 'ko'));
      return { total: solvers.length, solvers: solvers.slice(0, MAX_SOLVERS) };
    },
    /**
     * What another member's profile shows: the problems `memberId` solved outside battles and tournaments (the same
     * solves getSolvers lists under their name) and the ten most recent of them. Never code, submissions or attempts.
     */
    async getMemberSolves(memberId) {
      const file = memberFile(directory, `m:${memberId}`);
      await pending.get(file);
      await ensureDirectory();
      let record;
      try { record = await readRecord(file); }
      catch (error) { if (error instanceof SyntaxError || /^Invalid judge progress/.test(error.message)) return { solved: [], recent: [] }; throw error; }
      const visible = record.solved
        .filter(entry => !entry.context && !(entry.at === undefined && contestOnly(record, entry.number)))
        .map(entry => ({ number: entry.number, at: entry.at ?? entry.day * DAY_MS - KST_OFFSET_MS }));
      return {
        solved: visible.map(entry => entry.number).sort((a, b) => a - b),
        recent: visible.sort((a, b) => b.at - a.at || a.number - b.number).slice(0, MAX_RECENT),
      };
    },
    async getSubmissions(key, { number } = {}) {
      const file = memberFile(directory, key);
      await pending.get(file);
      await ensureDirectory();
      const { submissions = [] } = await readRecord(file);
      return submissions.filter(entry => number === undefined || entry.number === number).reverse();
    },
    /** Counts for vote-stats. Like getSolvers, battle and tournament activity is left out so a running match shows no progress. */
    async getStats() {
      const stats = {};
      for await (const record of readAll({ skipDamaged: true })) {
        for (const { number, context, at } of record.solved) {
          if (context || (at === undefined && contestOnly(record, number))) continue;
          (stats[number] ??= { solved: 0, accepted: 0, wrong: 0 }).solved++;
        }
        for (const { number, accepted, wrong, contestAccepted, contestWrong } of record.attempts ?? []) {
          const skip = contestAccepted === undefined ? contestFromLog(record, number) : { accepted: contestAccepted, wrong: contestWrong };
          const value = stats[number] ??= { solved: 0, accepted: 0, wrong: 0 };
          value.accepted += Math.max(0, accepted - skip.accepted);
          value.wrong += Math.max(0, wrong - skip.wrong);
        }
      }
      return stats;
    },
  };
}
