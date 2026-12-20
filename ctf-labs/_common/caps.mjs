// Query caps of the oracle labs, counted in the lab's own memory (nginx strips cookies, so a visitor has nothing to reset).
// A cap has a per-minute part (a sliding 60 s window) and a total part. `now` is injectable for tests.

/** `take(n)` counts n units all-or-nothing: { ok: true } or { ok: false, reason: 'minute' | 'total' | 'invalid', wait: seconds | null }. */
export function makeCap({ perMinute, total, now = Date.now }) {
  const buckets = new Map() // epoch second -> units; at most 60 entries, so the memory is bounded
  let used = 0
  const second = () => Math.floor(now() / 1000)
  const prune = (t) => { for (const s of buckets.keys()) if (s <= t - 60) buckets.delete(s) }
  const inWindow = () => { let sum = 0; for (const units of buckets.values()) sum += units; return sum }
  return {
    perMinute,
    total,
    take(n = 1) {
      if (!Number.isSafeInteger(n) || n < 1 || n > total) return { ok: false, reason: 'invalid', wait: null }
      const t = second()
      prune(t)
      if (used + n > total) return { ok: false, reason: 'total', wait: null }
      let running = inWindow()
      if (running + n > perMinute) {
        let wait = 60
        if (n <= perMinute) {
          for (const s of [...buckets.keys()].sort((a, b) => a - b)) {
            running -= buckets.get(s)
            if (running + n <= perMinute) { wait = s + 60 - t; break }
          }
        }
        return { ok: false, reason: 'minute', wait: Math.max(1, wait) }
      }
      buckets.set(t, (buckets.get(t) ?? 0) + n)
      used += n
      return { ok: true }
    },
    status() {
      prune(second())
      return { minute: inWindow(), used, perMinute, total }
    },
  }
}

/** The Korean text of a refusal. */
export const capMessage = (taken) => taken.reason === 'invalid'
  ? '질의 수가 올바르지 않습니다.'
  : taken.reason === 'total'
  ? '이 인스턴스에서 쓸 수 있는 전체 질의를 모두 썼습니다. 랩을 끝내고 새 인스턴스를 시작하세요.'
  : `1분에 보낼 수 있는 질의 한도를 넘었습니다. 약 ${taken.wait}초 뒤에 다시 보내세요.`

/** The counters shown on the page. */
export function capLine(label, cap) {
  const { minute, used, perMinute, total } = cap.status()
  return `${label}: 최근 1분 ${minute} / ${perMinute}, 전체 ${used} / ${total}`
}
