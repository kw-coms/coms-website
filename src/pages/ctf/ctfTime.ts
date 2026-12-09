/** Reads a server timestamp: one with a zone keeps it, a zoneless one is the server's local time (KST). */
export function parseServerTime(value: string): { at: Date; iso: string } {
  const trimmed = value.replace(/(\.\d{3})\d+/, '$1')
  const zoned = /(?:[zZ]|[+-]\d\d:?\d\d)$/.test(trimmed)
  const iso = zoned ? trimmed.replace(/([+-]\d\d)(\d\d)$/, '$1:$2') : `${trimmed}+09:00`
  return { at: new Date(iso), iso }
}

/** "방금 전", "3시간 전", "2일 전"; a week or more shows the date. */
export function relativeTime(at: Date, now = Date.now()): string {
  const minutes = Math.floor((now - at.getTime()) / 60000)
  if (minutes < 1) return '방금 전'
  if (minutes < 60) return `${minutes}분 전`
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)}시간 전`
  if (minutes < 60 * 24 * 7) return `${Math.floor(minutes / (60 * 24))}일 전`
  return new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'short', day: 'numeric' }).format(at)
}
