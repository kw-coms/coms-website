import RoomNowCard from './RoomNowCard'
import { useRef, type ReactNode } from 'react'
import { useWallWorks, WorksRow, WorksWall } from './WorksWall'
import WeeklyHomeCard from '../../features/weekly/WeeklyHomeCard'
import { Link } from 'react-router-dom'
import { ArrowRight, CalendarDays, Megaphone } from 'lucide-react'
import { navPages } from '../../data/homeContent'
import { homeGroups, learningLinks, memberLinks, toolLinks } from '../../data/homeDirectory'
import { defaultSiteSettings, type SiteSettings } from '../../services/siteSettingsApi'
import { isFullPageLink } from '../../utils/fullPageLink'
import { useSiteLayout } from '../../utils/siteLayout'
import { useCalm } from '../../hooks/useCalm'
import { useHomeHash } from '../../hooks/useHomeHash'
import { useMediaQuery } from '../../hooks/usePhone'
import { useRecruitClock } from '../../hooks/useRecruitClock'
import { recruitState } from '../../utils/recruitState'
import { useBigOpening } from './useBigOpening'
import './compact-home.css'

const navItem = (id: string) => navPages.find((item) => item.id === id)
const activityDate = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeZone: 'UTC' })

type Props = {
  member: boolean
  latestNotice: { id: string | number; title: string } | null
  settings: SiteSettings
  activity: { title: string; days: number; live: boolean } | null
  recentActivity: { title: string; date: string } | null
  // The 403호 theme brings its own title block and recruit links.
  drawingHero?: ReactNode
}

function activityWhen({ days, live }: { days: number; live: boolean }) {
  if (live) return '진행 중'
  return days === 0 ? '오늘' : `D-${days}`
}

function QuickLinks({ ids, label }: { ids: string[]; label: string }) {
  return (
    <ul className="compact-home__quick" aria-label={label}>
      {ids.map((id) => {
        const item = navItem(id)
        if (!item) return null
        const Icon = item.icon
        return (
          <li key={id}>
            <Link to={item.path}>{Icon && <Icon size={16} aria-hidden="true" />}{item.label}</Link>
          </li>
        )
      })}
    </ul>
  )
}

export default function CompactHome({ member, latestNotice, settings, activity, recentActivity, drawingHero }: Props) {
  useRecruitClock(settings)
  const siteLayout = useSiteLayout()
  useHomeHash()
  const works = useWallWorks(!drawingHero && siteLayout === 'intro')
  const wide = useMediaQuery('(min-width: 900px)')
  // On the smallest phones the learning links stay on the first screen and the works follow them.
  const smallest = useMediaQuery('(max-width: 340px)')
  const wall = works && wide
  const row = works && !wide && !smallest
  const calm = useCalm()
  const tall = useMediaQuery('(min-height: 600px)')
  const stage = useRef<HTMLDivElement | null>(null)
  const showRecruitmentPeriod = settings.recruitmentPeriod !== defaultSiteSettings.recruitmentPeriod
    && !`${settings.recruitCohort} ${recruitState(settings).label}`.includes(settings.recruitmentPeriod)
  // Also while the works are still loading, so the name does not jump from small to big.
  const big = useBigOpening(stage, Boolean(wall && tall && !calm), settings.homeHeroTitle, `${member} ${Boolean(works?.length)}`)

  // The drawing hero carries the recruit button and the #recruit anchor itself.
  const intro = drawingHero ? null : (
    <header id="opening" className="compact-home__intro">
      <h1>{wall ? <span className="compact-home__mark">{settings.homeHeroTitle}</span> : settings.homeHeroTitle}</h1>
      <p>{settings.homeHeroCopy}</p>

      {!member && (
        <div id="recruit" className="compact-home__recruit">
          <p className="compact-home__status">{settings.recruitCohort} {recruitState(settings).label}</p>
          {showRecruitmentPeriod && <p className="compact-home__period">{settings.recruitmentPeriod}</p>}
          <div className="compact-home__actions">
            <Link className="compact-home__primary" to="/recruit">{recruitState(settings).canApply ? '지원하기' : '모집 알림 받기'} <ArrowRight size={17} aria-hidden="true" /></Link>
            <Link className="compact-home__secondary" to="/recruit-notice">모집 공지</Link>
          </div>
        </div>
      )}
      {member && wall && (
        <div className="compact-home__today">
          {activity && <Link to="/activities#act-upcoming"><small>다음 일정</small><strong>{activity.title}</strong><em>{activityWhen(activity)}</em></Link>}
          <Link to={latestNotice ? `/notices/${encodeURIComponent(latestNotice.id)}` : '/notices'}><small>최근 공지</small><strong>{latestNotice?.title || '공지사항 보기'}</strong></Link>
        </div>
      )}
    </header>
  )
  const learning = (
    <nav className="compact-home__now" aria-label="지금 둘러보기">
      <h2 className="compact-home__now-title" id="compact-home-learning">배움과 실습</h2>
      <ul className="compact-home__learning" aria-labelledby="compact-home-learning">
        {learningLinks.map(({ id, label, note, path }) => {
          const item = navItem(id)
          if (!item) return null
          const to = path ?? item.path
          const Icon = item.icon
          return <li key={id}>
            <Link className="compact-home__learning-link" to={to} reloadDocument={isFullPageLink(to)}>
              <Icon size={18} aria-hidden="true" />
              <span><strong>{label}</strong><small>{note}</small></span>
            </Link>
          </li>
        })}
      </ul>
      <Link className="compact-home__next" to="/opportunities?sort=deadline&deadline=week">
        <CalendarDays size={20} aria-hidden="true" />
        <span><strong>외부 일정</strong><small>7일 내 신청 마감 보기</small></span>
        <ArrowRight className="compact-home__arrow" size={16} aria-hidden="true" />
      </Link>
      {activity && !(member && wall) && (
        <Link className="compact-home__next" to="/activities#act-upcoming">
          <CalendarDays size={20} aria-hidden="true" />
          <span><small>다음 일정</small><strong>{activity.title}</strong></span>
          <em>{activityWhen(activity)}</em>
        </Link>
      )}
      {recentActivity && (
        <Link className="compact-home__next" to="/activities#timeline">
          <CalendarDays size={20} aria-hidden="true" />
          <span><small>최근 활동</small><strong>{recentActivity.title}</strong></span>
          <em>{activityDate.format(Date.parse(recentActivity.date))}</em>
        </Link>
      )}
      {member && <WeeklyHomeCard className="compact-home__next" />}
      {member && !wall && (
        <Link className="compact-home__next" to={latestNotice ? `/notices/${encodeURIComponent(latestNotice.id)}` : '/notices'}>
          <Megaphone size={20} aria-hidden="true" />
          <span><strong>{latestNotice?.title || '공지사항 보기'}</strong><small>최근 동아리 공지</small></span>
          <ArrowRight className="compact-home__arrow" size={16} aria-hidden="true" />
        </Link>
      )}
    </nav>
  )
  const workFeature = (
    <section className="compact-home__work-feature" aria-label="회로 Lab 작품">
      <img src="/site-layout-lab.jpg" width="1152" height="591" decoding="async" alt="COM’s 회로 Lab에서 아두이노와 LED 회로를 연결한 화면" />
      <div><p>직접 만드는 컴퓨터 학술동아리</p><h2>배운 것을 작품으로.</h2>
        <Link to="/apps">부원 작품 보기 <ArrowRight size={17} aria-hidden="true" /></Link>
      </div>
    </section>
  )

  return (
    <main className={`compact-home theme-home${member ? ' compact-home--member' : ''}`}>
      <div className="compact-home__inner">
        {drawingHero}
        <div ref={stage} className={`compact-home__hero${big ? ' is-big' : ''}${drawingHero ? ' compact-home__hero--solo' : wall ? ' compact-home__hero--wall' : row ? ' compact-home__hero--row' : ''}`}>
          {wall ? <div className="compact-home__pin">{intro}<WorksWall works={works} /></div> : row ? <>{intro}<WorksRow works={works} /></> : siteLayout === 'learn' ? <>{learning}{intro}</> : siteLayout === 'works' ? <>{workFeature}{intro}{learning}</> : <>{intro}{learning}</>}
        </div>

        {(wall || row) && <div className="compact-home__below">{learning}</div>}
        {works && smallest && <WorksRow works={works} />}

        {member && <RoomNowCard />}

        {member && (
          <section id="members" className="compact-home__member" aria-label="부원 바로가기">
            <h2 className="compact-home__group-title">부원 바로가기</h2>
            <QuickLinks ids={memberLinks} label="부원 바로가기" />
            <details>
              <summary>활동 도구</summary>
              <QuickLinks ids={toolLinks} label="활동 도구" />
            </details>
          </section>
        )}

        <nav className="compact-home__directory" aria-label="홈 한눈에 보기">
          {homeGroups.map((group) => (
            <section id={group.id} key={group.id} className="compact-home__group" aria-labelledby={`compact-group-${group.id}`}>
              <h2 id={`compact-group-${group.id}`} className="compact-home__group-title">{group.title}</h2>
              <ul>
                {group.rows.map((row) => {
                  const item = navItem(row.id)
                  const Icon = row.icon ?? item?.icon
                  return (
                    <li key={row.id}>
                      <Link className="compact-home__row" to={row.path ?? item?.path ?? '/'}>
                        <span className="compact-home__icon" aria-hidden="true">{Icon && <Icon size={18} />}</span>
                        <span className="compact-home__row-text">
                          <strong>{row.label}</strong>
                          <small>{row.note}</small>
                        </span>
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
        </nav>
      </div>
    </main>
  )
}
