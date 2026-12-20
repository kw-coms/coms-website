// Short "browser · OS" label for a login row's User-Agent. First match wins, so the browsers
// whose UA also carries "Chrome/" or "Safari/" (Edge, Whale, Samsung, in-app) come first.
const BROWSERS: [RegExp, string][] = [
  [/KAKAOTALK/i, 'KakaoTalk'],
  [/NAVER\(inapp/, 'NAVER'],
  [/Edg(e|A|iOS)?\//, 'Edge'],
  [/OPR\/|Opera/, 'Opera'],
  [/Whale\//, 'Whale'],
  [/SamsungBrowser\//, 'Samsung Internet'],
  [/Firefox\/|FxiOS\//, 'Firefox'],
  [/Chrome\/|CriOS\//, 'Chrome'],
  [/Version\/[\d.]+.*Safari\//, 'Safari'],
]

// iOS before macOS (iPhone UAs say "like Mac OS X"), Android and ChromeOS before Linux.
const SYSTEMS: [RegExp, string][] = [
  [/iPhone|iPad|iPod/, 'iOS'],
  [/Android/, 'Android'],
  [/Windows/, 'Windows'],
  [/Macintosh|Mac OS X/, 'macOS'],
  [/CrOS/, 'ChromeOS'],
  [/Linux/, 'Linux'],
]

const match = (table: [RegExp, string][], text: string) => table.find(([pattern]) => pattern.test(text))?.[1]

export function deviceLabel(userAgent: string | null | undefined) {
  if (!userAgent) return '-'
  const browser = match(BROWSERS, userAgent) ?? '앱/기타'
  const system = match(SYSTEMS, userAgent)
  return system ? `${browser} · ${system}` : browser
}
