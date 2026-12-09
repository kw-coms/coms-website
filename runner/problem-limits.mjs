// Per-problem limits. Both fields are optional; a problem without them runs under the runner's global rule
// (CPU 1 s x language factor, 256 MiB), so absent limits change nothing. Values may only tighten the memory
// side: memoryLimitMb never exceeds the 256 MiB address-space cap the runner already applies.
// A problem may only tighten the judge: the time limit never goes above today's 1 s (times the language factor).
export const TIME_LIMIT_MS = { min: 250, max: 1000, default: 1000 };
export const MEMORY_LIMIT_MB = { min: 32, max: 256, default: 256 };
// RLIMIT_AS counts every mapping (libc, interpreter, stack), not only what a program allocates. A limit of N MB
// therefore sets AS = N + this fixed overhead (a hello world maps 2 MB in C, 5 MB in C++, 13 MB in Python), never
// above 256 MiB. Java (-Xmx) and JavaScript (--max-old-space-size) cap the heap itself and need no overhead.
export const AS_OVERHEAD_MB = { c: 16, cpp: 16, python: 32 };
// Heap caps the runner uses today; a smaller limit scales them down, a larger one never raises them.
export const JAVA_HEAP_MB = 192;
export const JAVASCRIPT_HEAP_MB = 128;

const inRange = (value, { min, max }) => Number.isSafeInteger(value) && value >= min && value <= max;

/** Throws when either field is present but not an integer inside its range. Absent (undefined) is valid. */
export function validateLimits(value) {
  if (value.timeLimitMs !== undefined && !inRange(value.timeLimitMs, TIME_LIMIT_MS)) {
    throw new RangeError(`timeLimitMs must be an integer from ${TIME_LIMIT_MS.min} to ${TIME_LIMIT_MS.max}`);
  }
  if (value.memoryLimitMb !== undefined && !inRange(value.memoryLimitMb, MEMORY_LIMIT_MB)) {
    throw new RangeError(`memoryLimitMb must be an integer from ${MEMORY_LIMIT_MB.min} to ${MEMORY_LIMIT_MB.max}`);
  }
}

/** The limits a problem sets explicitly (no defaults filled in), or undefined when it sets none. */
export function explicitLimits(problem) {
  if (problem?.timeLimitMs === undefined && problem?.memoryLimitMb === undefined) return undefined;
  const limits = {};
  if (problem.timeLimitMs !== undefined) limits.timeLimitMs = problem.timeLimitMs;
  if (problem.memoryLimitMb !== undefined) limits.memoryLimitMb = problem.memoryLimitMb;
  return limits;
}

/** What a problem is judged under, with the defaults filled in (also what the problem page shows). */
export const effectiveLimits = problem => ({
  timeLimitMs: problem?.timeLimitMs ?? TIME_LIMIT_MS.default,
  memoryLimitMb: problem?.memoryLimitMb ?? MEMORY_LIMIT_MB.default,
});

// A run that died of memory. Interpreters and the C++ runtime say so on stderr; a SIGKILL the supervisor did not
// send (it only kills after a timeout or truncation) is the container OOM killer.
// A C program that ignores a NULL from malloc just crashes (SIGSEGV): the runner cannot tell that from any other crash.
const MEMORY_STDERR = /std::bad_alloc|MemoryError|java\.lang\.OutOfMemoryError|heap out of memory|Cannot allocate memory|out of memory/i;
export const exceededMemory = ({ stderr = '', signal = null, timedOut = false, truncated = false, killed = false }) =>
  MEMORY_STDERR.test(stderr) || (signal === 'SIGKILL' && !killed && !timedOut && !truncated);
