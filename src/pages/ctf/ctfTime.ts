/** Reads a server timestamp: one with a zone keeps it, a zoneless one is the server's local time (KST). */
export function parseServerTime(value: string): { at: Date; iso: string } {
  const trimmed = value.replace(/(\.\d{3})\d+/, '$1')
  const zoned = /(?:[zZ]|[+-]\d\d:?\d\d)$/.test(trimmed)
  const iso = zoned ? trimmed.replace(/([+-]\d\d)(\d\d)$/, '$1:$2') : `${trimmed}+09:00`
  return { at: new Date(iso), iso }
}
