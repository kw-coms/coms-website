// Requests that change something keep running after the visitor opens another page (a photo upload, a post with files).
// The automatic reload after a deploy waits for them.
let pending = 0

export const hasPendingWrites = () => pending > 0

export function trackWrite<T>(write: Promise<T>): Promise<T> {
  pending++
  return write.finally(() => { pending-- })
}
