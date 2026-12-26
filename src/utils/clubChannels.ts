import { storeValue } from './themeColors'

// What this browser remembers about the channels, per member. Only ids are kept, never an address.
const openedKey = (owner: string) => `coms:channels-opened:v1:${owner}`
const welcomeKey = (owner: string) => `coms:channels-welcome-off:v1:${owner}`
const NEWCOMER_MS = 30 * 24 * 60 * 60 * 1000

const read = (key: string) => {
  try { return window.localStorage.getItem(key) ?? '' } catch { return '' }
}

export const readOpened = (owner: string) => read(openedKey(owner)).split(',').filter(Boolean)

export function markOpened(owner: string, id: string) {
  const next = [...new Set([...readOpened(owner), id])]
  storeValue(openedKey(owner), next.join(','))
  return next
}

export const welcomeDismissed = (owner: string) => read(welcomeKey(owner)) === '1'
export const dismissWelcome = (owner: string) => storeValue(welcomeKey(owner), '1')

export const isNewcomer = (joinedAt: string | undefined | null, now: number) => now - Date.parse(joinedAt ?? '') < NEWCOMER_MS

export function channelKind(url: string, siteHost: string): 'kakao' | 'discord' | 'home' | 'other' {
  let host: string
  try { host = new URL(url).hostname } catch { return 'other' }
  if (/(^|\.)kakao\.com$/.test(host)) return 'kakao'
  if (/^(discord\.gg|(.*\.)?discord(app)?\.com)$/.test(host)) return 'discord'
  return host === siteHost ? 'home' : 'other'
}

// A default Discord invite stops working after a few days.
export const isDiscordInvite = (url: string) => /^https:\/\/(discord\.gg\/|(www\.)?discord(app)?\.com\/invite\/)/i.test(url.trim())
