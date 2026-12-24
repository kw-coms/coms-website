import { type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { navPages } from '../../../../data/homeContent'
import { homeGroups, learningLinks, memberLinks, toolLinks, type HomeRow } from '../../../../data/homeDirectory'
import { useWeeklySummary } from '../../../../features/weekly/useWeeklyDigest'
import { useCalm } from '../../../../hooks/useCalm'
import { useHomeHash } from '../../../../hooks/useHomeHash'
import { useRecruitClock } from '../../../../hooks/useRecruitClock'
import type { SiteSettings } from '../../../../services/siteSettingsApi'
import { isFullPageLink } from '../../../../utils/fullPageLink'
import { recruitState } from '../../../../utils/recruitState'
import { useSiteLayout } from '../../../../utils/siteLayout'
import RoomNowCard from '../../RoomNowCard'
import { COMPUTER, HOME_ICONS } from './homeIcons'
import { Px, Wordmark } from './pixel'

// The one-screen home of the retro theme: a tidy desktop with every window already open. The scroll home (RetroScroll) is the
// guided tour of the same desktop; this one is for finding the way, so each entry is one click away.
// The title bars carry no minimise or close buttons because these windows do neither.

type Props = {
  member: boolean
  settings: SiteSettings
  activity: { title: string; days: number; live: boolean } | null
  recentActivity: { title: string; date: string } | null
  latestNotice: { id: string | number; title: string } | null
}
type Tile = { id: string; label: string; note?: string; to: string }

const dayMonth = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', timeZone: 'UTC' })
const pathOf = (id: string) => navPages.find((item) => item.id === id)?.path

const toTile = (row: HomeRow): Tile[] => {
  const to = row.path ?? pathOf(row.id)
  return to ? [{ id: row.id, label: row.label, note: row.note, to }] : []
}
const menuTiles = (ids: string[]): Tile[] => ids.flatMap((id) => {
  const item = navPages.find((page) => page.id === id)
  return item ? [{ id, label: item.label, to: item.path }] : []
})
const rowsOf = (group: string) => homeGroups.find((item) => item.id === group)?.rows ?? []

function Pane({ id, title, className = '', children }: { id: string; title: string; className?: string; children: ReactNode }) {
  return (
    <section id={id} className={`rs-win rs-pane-home ${className}`} aria-labelledby={`${id}-h`}>
      <div className="rs-win__bar"><h2 id={`${id}-h`}>{title}</h2></div>
      <div className="rs-win__body">{children}</div>
    </section>
  )
}

function Tiles({ items, label }: { items: Tile[]; label: string }) {
  return (
    <ul className="rs-tiles" aria-label={label}>
      {items.map((item) => (
        <li key={item.id} data-id={item.id}>
          <Link to={item.to} reloadDocument={isFullPageLink(item.to)}>
            {HOME_ICONS[item.id] && <Px art={HOME_ICONS[item.id]} />}
            <span><strong>{item.label}</strong>{item.note && <small>{item.note}</small>}</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}

function Today({ latestNotice }: Pick<Props, 'latestNotice'>) {
  const weekly = useWeeklySummary()
  return (
    <Pane id="rs-today" title="오늘" className="rs-home__side">
      <Tiles label="오늘 볼 것" items={[
        { id: 'notices', label: latestNotice?.title || '공지사항 보기', note: '최근 동아리 공지', to: latestNotice ? `/notices/${encodeURIComponent(latestNotice.id)}` : '/notices' },
        { id: 'weekly', label: '이번 주', note: weekly, to: '/weekly' },
      ]} />
      <RoomNowCard />
    </Pane>
  )
}

export default function RetroHome({ member, settings, activity, recentActivity, latestNotice }: Props) {
  const lead = useSiteLayout()
  const calm = useCalm()
  useRecruitClock(settings)
  useHomeHash()
  const recruit = recruitState(settings)
  const title = settings.homeHeroTitle

  const event: Tile[] = activity
    ? [{ id: 'event', label: activity.title, note: `다음 일정, ${activity.live ? '진행 중' : activity.days === 0 ? '오늘' : `D-${activity.days}`}`, to: '/activities#act-upcoming' }]
    : recentActivity ? [{ id: 'event', label: recentActivity.title, note: `최근 활동, ${dayMonth.format(Date.parse(recentActivity.date)).replace(' ', '\u00a0')}`, to: '/activities#timeline' }] : []

  const club = { id: 'about', title: '동아리', tiles: [...rowsOf('about').flatMap(toTile), ...event] }
  const learn = { id: 'activities', title: '배움', tiles: [...learningLinks.filter((row) => row.id !== 'apps'), ...rowsOf('activities')].flatMap(toTile) }
  const works = {
    id: 'projects', title: '작품과 대회',
    tiles: [...learningLinks.filter((row) => row.id === 'apps'), ...rowsOf('projects'), { id: 'opportunities', label: '외부 일정', note: '7일 내 신청 마감 보기', path: '/opportunities?sort=deadline&deadline=week' }].flatMap(toTile),
  }
  const windows = lead === 'learn' ? [learn, club, works] : lead === 'works' ? [works, club, learn] : [club, learn, works]

  return (
    <main className="rs-scroll rs-home theme-home" data-lead={lead} data-member={member || undefined} data-motion={calm ? undefined : 'on'}>
      <div className="rs-wall" aria-hidden="true"><i /><i /><i /><b /></div>
      <div className="rs-crt" aria-hidden="true" />
      <div className="rs-home__desk">
        <header id="opening" className="rs-home__brand">
          <h1>{/^COM['’]s$/i.test(title.trim()) ? <><Wordmark /><span className="rs-sr">{title}</span></> : title}</h1>
          <p>{settings.homeHeroCopy}</p>
        </header>

        {member ? <Today latestNotice={latestNotice} /> : (
          <Pane id="recruit" title={`${settings.recruitCohort} ${recruit.label}`.trim()} className="rs-home__side">
            <div className="rs-home__recruit">
              <Px art={COMPUTER} />
              <p>{settings.recruitmentPeriod}</p>
              <div className="rs-actions">
                <Link className="rs-btn rs-btn--go" to="/recruit">{recruit.canApply ? '지원하기' : '모집 알림 받기'}</Link>
                <Link className="rs-btn" to="/recruit-notice">모집 공지</Link>
              </div>
            </div>
          </Pane>
        )}

        {member && (
          <Pane id="members" title="부원" className="rs-home__row">
            <Tiles items={menuTiles([...memberLinks, ...toolLinks])} label="부원 바로가기" />
          </Pane>
        )}

        {windows.map((item, index) => (
          <Pane key={item.id} id={item.id} title={item.title} className={index === 0 ? 'rs-home__lead' : ''}>
            {lead === 'works' && index === 0 && <img src="/site-layout-lab.jpg" width="1152" height="591" decoding="async" alt="COM’s 회로 Lab에서 아두이노와 LED 회로를 연결한 화면" />}
            <Tiles items={item.tiles} label={item.title} />
          </Pane>
        ))}
      </div>
    </main>
  )
}
