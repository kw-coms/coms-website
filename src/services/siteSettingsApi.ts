import { request, requestOptional } from './apiClient'
import type { RecruitMode } from '../utils/recruitState'

// 동아리방 출입 비밀번호 — 회원(USER) 이상 전용 endpoint.
export function getClubRoom(): Promise<{ doorCode: string }> {
  return request('/api/club-room')
}

export function updateClubRoom(doorCode: string): Promise<{ doorCode: string }> {
  return request('/api/admin/club-room', {
    method: 'PUT',
    body: JSON.stringify({ doorCode }),
  })
}

export type SiteSettingsContactLink = {
  label: string
  href: string
}

export type SiteSettings = {
  semesterLabel: string
  recruitmentStatus: string
  recruitmentPeriod: string
  recruitCohort: string
  recruitFee: string
  recruitRoom: string
  recruitHeadline: string
  homeHeroTitle: string
  homeHeroCopy: string
  contactLinks: SiteSettingsContactLink[]
  askEnabled: boolean
  // Left out by payloads from before the recruit mode existed; recruitState() then reads the status text.
  recruitMode?: RecruitMode
  // Seoul date-time without a zone, e.g. "2026-12-20T09:00:00".
  recruitStartAt?: string | null
  recruitEndAt?: string | null
  recruitApplyUrl: string
}

export type AdminSiteSettings = SiteSettings & { askInboxEmail: string }

export const defaultSiteSettings: SiteSettings = {
  semesterLabel: '2026 Semester Ready',
  recruitmentStatus: '모집 안내',
  recruitmentPeriod: '상세 일정은 COM\'s 공식 채널과 학내 공지를 통해 안내됩니다.',
  recruitCohort: '60기',
  recruitFee: '2만원',
  recruitRoom: '복지관 403호',
  recruitHeadline: '지금 60기 상시 모집 중',
  homeHeroTitle: 'COM\'s',
  homeHeroCopy: '배우고, 만들고, 성장하는 광운대학교 컴퓨터 학술동아리.',
  contactLinks: [{ label: 'Mail', href: 'mailto:kwcoms69@gmail.com' }],
  askEnabled: false,
  recruitApplyUrl: '',
}

export const defaultAdminSiteSettings: AdminSiteSettings = { ...defaultSiteSettings, askInboxEmail: '' }

function clean(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

function cleanLinks(value: unknown): SiteSettingsContactLink[] {
  if (!Array.isArray(value)) return defaultSiteSettings.contactLinks
  const links = value
    .map((link) => ({
      label: clean(link?.label),
      href: clean(link?.href),
    }))
    .filter((link) => link.label && link.href)
  return links.length > 0 ? links : defaultSiteSettings.contactLinks
}

function isRecruitMode(value: unknown): value is RecruitMode {
  return value === 'ALWAYS_OPEN' || value === 'PERIOD' || value === 'CLOSED'
}

export function normalizeSiteSettings(value: Partial<SiteSettings> | null | undefined): SiteSettings {
  return {
    semesterLabel: clean(value?.semesterLabel) || defaultSiteSettings.semesterLabel,
    recruitmentStatus: clean(value?.recruitmentStatus) || defaultSiteSettings.recruitmentStatus,
    recruitmentPeriod: clean(value?.recruitmentPeriod) || defaultSiteSettings.recruitmentPeriod,
    recruitCohort: clean(value?.recruitCohort) || defaultSiteSettings.recruitCohort,
    recruitFee: clean(value?.recruitFee) || defaultSiteSettings.recruitFee,
    recruitRoom: clean(value?.recruitRoom) || defaultSiteSettings.recruitRoom,
    recruitHeadline: clean(value?.recruitHeadline) || defaultSiteSettings.recruitHeadline,
    homeHeroTitle: clean(value?.homeHeroTitle) || defaultSiteSettings.homeHeroTitle,
    homeHeroCopy: clean(value?.homeHeroCopy) || defaultSiteSettings.homeHeroCopy,
    contactLinks: cleanLinks(value?.contactLinks),
    askEnabled: value?.askEnabled === true,
    recruitMode: isRecruitMode(value?.recruitMode) ? value.recruitMode : undefined,
    recruitStartAt: clean(value?.recruitStartAt) || null,
    recruitEndAt: clean(value?.recruitEndAt) || null,
    recruitApplyUrl: clean(value?.recruitApplyUrl),
  }
}

export function normalizeAdminSiteSettings(value: Partial<AdminSiteSettings> | null | undefined): AdminSiteSettings {
  return { ...normalizeSiteSettings(value), askInboxEmail: clean(value?.askInboxEmail) }
}

export function siteSettingsPayload(settings: AdminSiteSettings) {
  const { askEnabled, ...publicFields } = normalizeSiteSettings(settings)
  void askEnabled
  return { ...publicFields, askInboxEmail: clean(settings.askInboxEmail) }
}

export async function getPublicSiteSettings() {
  const data = await requestOptional('/api/site-settings', {}, defaultSiteSettings)
  return normalizeSiteSettings(data)
}

export async function getAdminSiteSettings() {
  return normalizeAdminSiteSettings(await request('/api/admin/site-settings'))
}

export async function publishSiteSettings(settings: AdminSiteSettings) {
  return normalizeAdminSiteSettings(await request('/api/admin/site-settings', {
    method: 'PUT',
    body: JSON.stringify(siteSettingsPayload(settings)),
  }))
}

// Members-only chat and account links. Never part of the public settings payload above.
export type ChannelGroup = 'MUST' | 'ACTIVITY' | 'OTHER'
export type ClubChannel = { id: string | null; name: string; url: string; description: string; group: ChannelGroup }
export type ClubChannels = { revision: number; channels: ClubChannel[] }

export function getClubChannels(): Promise<ClubChannels> {
  return request('/api/club-channels')
}

export function saveClubChannels(expectedRevision: number, channels: ClubChannel[]): Promise<ClubChannels> {
  return request('/api/admin/club-channels', { method: 'PUT', body: JSON.stringify({ expectedRevision, channels }) })
}
