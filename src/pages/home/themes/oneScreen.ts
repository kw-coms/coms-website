import { navPages } from '../../../data/homeContent'
import { homeGroups, learningLinks, memberLinks, toolLinks, type HomeRow } from '../../../data/homeDirectory'
import { useWeeklySummary } from '../../../features/weekly/useWeeklyDigest'
import { useHomeHash } from '../../../hooks/useHomeHash'
import { useRecruitClock } from '../../../hooks/useRecruitClock'
import type { SiteSettings } from '../../../services/siteSettingsApi'
import { recruitState } from '../../../utils/recruitState'
import { useSiteLayout } from '../../../utils/siteLayout'

// What a themed one-screen home shows: the same entries as the shared CompactHome, sorted into three groups. A theme only draws them.

export type OneScreenProps = {
  member: boolean
  settings: SiteSettings
  activity: { title: string; days: number; live: boolean } | null
  recentActivity: { title: string; date: string } | null
  latestNotice: { id: string | number; title: string } | null
}
export type HomeEntry = { id: string; label: string; note?: string; to: string }
export type HomeGroup = { id: 'about' | 'activities' | 'projects'; title: string; entries: HomeEntry[] }

const dayMonth = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', timeZone: 'UTC' })
const pageOf = (id: string) => navPages.find((item) => item.id === id)

const toEntry = (row: HomeRow): HomeEntry[] => {
  const to = row.path ?? pageOf(row.id)?.path
  return to ? [{ id: row.id, label: row.label, note: row.note, to }] : []
}
const rowsOf = (group: string) => homeGroups.find((item) => item.id === group)?.rows ?? []

export function useOneScreen({ settings, activity, recentActivity, latestNotice }: OneScreenProps) {
  const lead = useSiteLayout()
  const weekly = useWeeklySummary()
  useRecruitClock(settings)
  useHomeHash()

  const event: HomeEntry[] = activity
    ? [{ id: 'event', label: activity.title, note: `다음 일정, ${activity.live ? '진행 중' : activity.days === 0 ? '오늘' : `D-${activity.days}`}`, to: '/activities#act-upcoming' }]
    : recentActivity ? [{ id: 'event', label: recentActivity.title, note: `최근 활동, ${dayMonth.format(Date.parse(recentActivity.date)).replace(' ', '\u00a0')}`, to: '/activities#timeline' }] : []

  const club: HomeGroup = { id: 'about', title: '동아리', entries: [...rowsOf('about').flatMap(toEntry), ...event] }
  const learn: HomeGroup = { id: 'activities', title: '배움', entries: [...learningLinks.filter((row) => row.id !== 'apps'), ...rowsOf('activities')].flatMap(toEntry) }
  const works: HomeGroup = {
    id: 'projects', title: '작품과 대회',
    entries: [...learningLinks.filter((row) => row.id === 'apps'), ...rowsOf('projects'), { id: 'opportunities', label: '외부 일정', note: '7일 내 신청 마감 보기', path: '/opportunities?sort=deadline&deadline=week' }].flatMap(toEntry),
  }

  return {
    lead,
    recruit: recruitState(settings),
    /** The chosen site layout decides which group comes first. */
    groups: lead === 'learn' ? [learn, club, works] : lead === 'works' ? [works, club, learn] : [club, learn, works],
    today: [
      { id: 'notices', label: latestNotice?.title || '공지사항 보기', note: '최근 동아리 공지', to: latestNotice ? `/notices/${encodeURIComponent(latestNotice.id)}` : '/notices' },
      { id: 'weekly', label: '이번 주', note: weekly, to: '/weekly' },
    ] satisfies HomeEntry[],
    tools: [...memberLinks, ...toolLinks].flatMap((id): HomeEntry[] => {
      const item = pageOf(id)
      return item ? [{ id, label: item.label, to: item.path }] : []
    }),
  }
}
