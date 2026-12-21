import RoomNowCard from './RoomNowCard'
import { useEffect, type ReactNode } from 'react'
import WeeklyHomeCard from '../../features/weekly/WeeklyHomeCard'
import { Link, useLocation } from 'react-router-dom'
import { ArrowRight, CalendarDays, Megaphone, Users, type LucideIcon } from 'lucide-react'
import { navGroups } from '../../data/homeContent'
import type { SiteSettings } from '../../services/siteSettingsApi'
import { isFullPageLink } from '../../utils/fullPageLink'
import { useSiteLayout } from '../../utils/siteLayout'
import { useRecruitClock } from '../../hooks/useRecruitClock'
import { recruitState } from '../../utils/recruitState'
import './compact-home.css'

const navItems = navGroups.flatMap((group) => group.items)
const navItem = (id: string) => navItems.find((item) => item.id === id)
const activityDate = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeZone: 'UTC' })

type Row = { id: string; label: string; note: string; path?: string; icon?: LucideIcon }

// The directory: three groups a visitor actually looks for, each row saying what is behind it.
const groups: { id: string; title: string; rows: Row[] }[] = [
  {
    id: 'about',
    title: '동아리',
    rows: [
      { id: 'about', label: '동아리 소개', note: '어떤 동아리이고 무엇을 하는지' },
      { id: 'activities', label: '활동 보기', note: '올해 한 일과 다가오는 일정' },
      { id: 'contact', label: '문의하기', note: '공동 행사·연합 활동 제안' },
    ],
  },
  {
    id: 'activities',
    title: '함께 배우기',
    rows: [
      { id: 'study-groups', label: '스터디 모임', note: '함께할 스터디를 찾거나 제안하기', path: '/study/groups', icon: Users },
    ],
  },
  {
    id: 'projects',
    title: '만들고 겨루기',
    rows: [
      { id: 'projects', label: '프로젝트', note: '부원들이 만든 프로젝트' },
      { id: 'hackathon', label: '해커톤', note: '해커톤 작품과 결과' },
    ],
  },
]

const learningLinks = [
  { id: 'study', label: '스터디 자료', note: '입문 강의' },
  { id: 'algorithms', label: '오늘의 문제', note: '알고리즘 풀이', path: '/study/algorithms#daily-challenge' },
  { id: 'lab', label: '회로 Lab', note: '아두이노 실습' },
  { id: 'apps', label: '부원 작품', note: '직접 만든 웹·앱' },
]

const memberLinks = ['community', 'resources', 'monthly-calendar', 'team-projects', 'activity-events']
const toolLinks = ['gatherings', 'meet', 'attendance', 'draw']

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
  const { hash } = useLocation()
  useRecruitClock(settings)
  const siteLayout = useSiteLayout()
  useEffect(() => {
    if (['#about', '#activities', '#projects', '#recruit', '#members'].includes(hash)) {
      document.getElementById(hash.slice(1))?.scrollIntoView()
    }
  }, [hash])

  // The drawing hero carries the recruit button and the #recruit anchor itself.
  const intro = drawingHero ? null : (
    <header id="opening" className="compact-home__intro">
      <h1>{settings.homeHeroTitle}</h1>
      <p>{settings.homeHeroCopy}</p>

      {!member && (
        <div id="recruit" className="compact-home__recruit">
          <p className="compact-home__status">{settings.recruitCohort} {recruitState(settings).label}</p>
          <p className="compact-home__period">{settings.recruitmentPeriod}</p>
          <div className="compact-home__actions">
            <Link className="compact-home__primary" to="/recruit">{recruitState(settings).canApply ? '지원하기' : '모집 알림 받기'} <ArrowRight size={17} aria-hidden="true" /></Link>
            <Link className="compact-home__secondary" to="/recruit-notice">모집 공지</Link>
          </div>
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
      {activity && (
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
      {member && (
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
    <main className="compact-home theme-home">
      <div className="compact-home__inner">
        {drawingHero}
        <div className={`compact-home__hero${drawingHero ? ' compact-home__hero--solo' : ''}`}>
          {siteLayout === 'learn' ? <>{learning}{intro}</> : siteLayout === 'works' ? <>{workFeature}{intro}{learning}</> : <>{intro}{learning}</>}
        </div>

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
          {groups.map((group) => (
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
