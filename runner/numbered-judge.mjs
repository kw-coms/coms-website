import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { validateLimits } from './problem-limits.mjs';

const supported = new Set(['c', 'cpp', 'java', 'python', 'javascript']);
const inputBytes = value => Buffer.byteLength(value, 'utf8');

// Match the existing study grader's tokens, lines and finite-float comparison rules.
export function matchesOutput(actual, expected, mode = 'tokens') {
  if (mode === 'lines') {
    const lines = text => text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
    return JSON.stringify(lines(actual)) === JSON.stringify(lines(expected));
  }
  const tokens = text => text.trim().split(/\s+/u).filter(Boolean);
  const left = tokens(actual), right = tokens(expected);
  if (left.length !== right.length) return false;
  const decimal = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
  return left.every((token, index) => {
    if (typeof mode !== 'object' || !decimal.test(token) || !decimal.test(right[index])) return token === right[index];
    const value = Number(token), target = Number(right[index]);
    return Number.isFinite(value) && Number.isFinite(target)
      && Math.abs(value - target) <= mode.float * Math.max(1, Math.abs(target));
  });
}

// The canonical text two outputs share exactly when matchesOutput says they match (tokens and lines modes;
// float tolerance has no canonical form). Hidden cases store only the SHA-256 of this text.
export function normalizeOutput(text, mode = 'tokens') {
  if (mode === 'lines') return text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  if (mode !== 'tokens') throw new Error('Hidden cases support only tokens and lines comparison');
  return text.trim().split(/\s+/u).filter(Boolean).join(' ');
}
// Same digest as hashing normalizeOutput(text, mode), without building the normalized copy of a hidden case's
// output (up to 4 MiB): tokens are hashed one by one with the single spaces between them, and lines mode
// normalizes 64 Ki-character pieces (a whole 4 MiB run of '\r' replaced at once costs hundreds of MiB).
export function outputDigest(text, mode = 'tokens') {
  const hash = createHash('sha256');
  if (mode === 'lines') {
    // The one final '\n' that normalizeOutput drops comes from a final '\r\n', '\r' or '\n'.
    const end = text.endsWith('\r\n') ? text.length - 2 : /[\r\n]$/.test(text) ? text.length - 1 : text.length;
    for (let start = 0; start < end;) {
      let stop = Math.min(start + 65_536, end);
      // Never split a '\r\n' pair or a surrogate pair (each piece is UTF-8 encoded on its own).
      if (stop < end && (text[stop - 1] === '\r' && text[stop] === '\n' || /[\ud800-\udbff]/.test(text[stop - 1]))) stop++;
      hash.update(text.slice(start, stop).replace(/\r\n?/g, '\n'));
      start = stop;
    }
    return hash.digest('hex');
  }
  if (mode !== 'tokens') return hash.update(normalizeOutput(text, mode)).digest('hex');
  let first = true;
  for (const [token] of text.matchAll(/\S+/gu)) { hash.update(first ? token : ` ${token}`); first = false; }
  return hash.digest('hex');
}

export function loadNumberedProblems(file) {
  const bank = JSON.parse(readFileSync(file, 'utf8'));
  if (!bank || typeof bank !== 'object' || Array.isArray(bank)) throw new Error('Invalid numbered problem bank');
  for (const [number, problem] of Object.entries(bank)) {
    if (!/^[1-9]\d*$/.test(number) || !Number.isSafeInteger(Number(number)) ||
        !problem || typeof problem !== 'object' || Array.isArray(problem) ||
        !Array.isArray(problem.langs) || !problem.langs.length ||
        problem.langs.some(lang => !supported.has(lang)) || new Set(problem.langs).size !== problem.langs.length ||
        (problem.compare !== undefined && problem.compare !== 'tokens' && problem.compare !== 'lines' &&
          (!problem.compare || typeof problem.compare !== 'object' || !Number.isFinite(problem.compare.float) || problem.compare.float < 0)) ||
        (problem.harness !== undefined &&
          (!problem.harness || typeof problem.harness !== 'object' || Array.isArray(problem.harness) ||
            Object.entries(problem.harness).some(([lang, code]) => {
              const marker = lang === 'python' ? '#@USER@' : '/*@USER@*/';
              return !problem.langs.includes(lang) || typeof code !== 'string' || code.split(marker).length !== 2;
            }))) ||
        !Array.isArray(problem.cases) || problem.cases.length < 1 || problem.cases.length > 10 ||
        problem.cases.some(entry => typeof entry.stdin !== 'string' || typeof entry.expected !== 'string' ||
          inputBytes(entry.stdin) > 16 * 1024) ||
        problem.cases.reduce((sum, entry) => sum + inputBytes(entry.stdin), 0) > 32 * 1024) {
      throw new Error(`Invalid numbered problem ${number}`);
    }
    try { validateLimits(problem); } catch (error) { throw new Error(`Invalid numbered problem ${number}: ${error.message}`); }
  }
  return bank;
}

export function buildNumberedCode(problem, lang, code) {
  const harness = problem.harness?.[lang];
  if (!harness) return code;
  const marker = lang === 'python' ? '#@USER@' : '/*@USER@*/';
  if (harness.split(marker).length !== 2) throw new Error('Invalid numbered problem harness');
  return harness.replace(marker, () => code);
}

// `hidden` generated cases follow the visible ones in output.results. Their run carries `passed` (the output
// digest matched, decided inside the job) instead of any output, so nothing about them can reach the response.
export function gradeNumberedOutput(problem, output, hidden = 0) {
  const compileError = output.stage === 'compile';
  const total = problem.cases.length + hidden;
  if (!compileError && (!Array.isArray(output.results) || output.results.length !== total)) {
    throw new Error('Incomplete numbered judge result');
  }
  const verdicts = compileError ? [] : output.results.map((run, index) => {
    if (!run || run.skipped) return 'skipped';
    if (run.timedOut) return 'timeout';
    if (run.truncated) return 'truncated';
    if (run.exitCode !== 0 || run.signal) return run.memory === true ? 'memory' : 'runtime';
    if (index >= problem.cases.length) return run.passed === true ? 'correct' : 'wrong';
    return matchesOutput(run.stdout ?? '', problem.cases[index].expected, problem.compare) ? 'correct' : 'wrong';
  });
  const passed = verdicts.filter(verdict => verdict === 'correct').length;
  return {
    passed,
    total,
    solved: !compileError && passed === total,
    verdicts,
    diagnostics: compileError ? output.diagnostics ?? [] : [],
    compileError,
    stderr: compileError ? output.stderr ?? '' : '',
    timeMs: output.timeMs ?? 0,
    // The last hiddenCount verdicts belong to hidden cases (shown as "숨은 테스트 k", never with data).
    ...(hidden ? { hiddenCount: hidden } : {}),
  };
}

const FAILURE_VERDICTS = { timeout: 'timeout', memory: 'memory', runtime: 'runtime', truncated: 'truncated', wrong: 'wrong' };

export function submissionVerdict(judge) {
  if (judge.compileError) return 'compile';
  if (judge.solved) return 'accepted';
  const first = judge.verdicts.find(verdict => verdict !== 'correct' && verdict !== 'skipped');
  // Every case that ran passed, but the shared time budget ran out before the rest: that is a time limit, not a wrong answer.
  if (first === undefined && judge.verdicts.includes('skipped')) return 'timeout';
  return FAILURE_VERDICTS[first] ?? 'wrong';
}
