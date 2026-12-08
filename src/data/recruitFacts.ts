import { defaultSiteSettings, type SiteSettings } from '../services/siteSettingsApi'
import { recruitState } from '../utils/recruitState'

// Shared recruitment copy for the activity aside and recruit pages.
export function recruitHeading(settings: SiteSettings = defaultSiteSettings) {
  // The admin's mode decides the wording; the headline text below only serves payloads without a mode.
  if (settings.recruitMode) return `${settings.recruitCohort} ${recruitState(settings).label}`
  // Existing site-settings rows still carry this legacy default after status and period change.
  return settings.recruitHeadline === '지금 60기 상시 모집 중'
    ? `${settings.recruitCohort} ${settings.recruitmentStatus}`
    : settings.recruitHeadline
}

export function recruitSummary(settings: SiteSettings = defaultSiteSettings) {
  return `${settings.recruitCohort} ${recruitState(settings).label} · ${settings.recruitmentPeriod} 코딩이 처음이어도 괜찮습니다. 회비는 ${settings.recruitFee}, 동아리방은 ${settings.recruitRoom}입니다.`
}

export function recruitFactRows(settings: SiteSettings = defaultSiteSettings): { label: string; value: string }[] {
  return [
    { label: '모집', value: `${settings.recruitCohort} ${recruitState(settings).label}` },
    { label: '일정', value: settings.recruitmentPeriod },
    { label: '경험', value: '코딩이 처음이어도 괜찮아요' },
    { label: '회비', value: settings.recruitFee },
    { label: '동아리방', value: settings.recruitRoom },
  ]
}
