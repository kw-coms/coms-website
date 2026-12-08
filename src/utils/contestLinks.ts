// Contest links come from third-party feeds. Only an https address on the two contest sites is
// turned into a link; anything else is shown as plain text instead.
const ALLOWED_HOSTS = ['codeforces.com', 'ctftime.org']

export function safeContestHref(url: unknown): string | null {
  if (typeof url !== 'string') return null
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return null
    const host = parsed.hostname.toLowerCase()
    return ALLOWED_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`)) ? parsed.href : null
  } catch {
    return null
  }
}
