import { useEffect, useState, useSyncExternalStore, type ComponentProps } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { projectDetails } from '../../../data/homeContent'
import type { SiteSettings } from '../../../services/siteSettingsApi'
import { isFullPageLink } from '../../../utils/fullPageLink'
import Room403Drawing from './Room403Drawing'
import { ZONES, type ZoneId } from './zones'
import './room403.css'

type Props = {
  settings: SiteSettings
  activity: { title: string; days: number; live: boolean } | null
  recentActivity: { title: string; date: string } | null
}

const FOUNDED_YEAR = 1969
const MOBILE = '(max-width: 959px)'
const kst = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })

const subscribeMobile = (notify: () => void) => {
  const mq = window.matchMedia(MOBILE)
  mq.addEventListener('change', notify)
  return () => mq.removeEventListener('change', notify)
}
const useMobile = () => useSyncExternalStore(subscribeMobile, () => window.matchMedia(MOBILE).matches, () => false)

function KstClock() {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [])
  return <span className="r4-mono">KST {kst.format(now)}</span>
}

const ROUTES: Record<ZoneId, string> = {
  board: '/notices',
  circuit: '/lab/',
  study: '/study',
  project: '/projects',
  events: '/activities',
  door: '/recruit',
  problem: '/study/algorithms',
}

// Only what the public site already knows is shown live (recruit settings, the activity timeline,
// the project list). Everything else stays a plain description of what the place is for.
function zoneCopy(id: ZoneId, { settings, activity, recentActivity }: Props): { line: string; meta: string } {
  switch (id) {
    case 'board':
      return { line: '공지가 붙는 벽', meta: '공지는 누구나 · 커뮤니티는 로그인' }
    case 'circuit':
      return { line: '회로 Lab', meta: '브라우저에서 아두이노 회로 실습' }
    case 'study':
      return { line: '스터디와 입문 자료', meta: '함께할 스터디 찾기' }
    case 'project':
      return { line: projectDetails[0].title, meta: `프로젝트 ${projectDetails.length}종 진행` }
    case 'events':
      if (activity) return { line: activity.title, meta: `다음 일정 · ${activity.live ? '진행 중' : activity.days === 0 ? '오늘' : `D-${activity.days}`}` }
      if (recentActivity) return { line: recentActivity.title, meta: '최근 활동' }
      return { line: '활동 일정과 기록', meta: '세미나 · 행사 · 해커톤' }
    case 'door':
      return { line: `${settings.recruitCohort} ${settings.recruitmentStatus}`, meta: `회비 ${settings.recruitFee} · ${settings.recruitRoom}` }
    default:
      return { line: '알고리즘 문제와 CTF', meta: '코드를 제출하면 바로 채점' }
  }
}

function ZoneLink({ id, ...rest }: { id: ZoneId } & Omit<ComponentProps<typeof Link>, 'to' | 'reloadDocument'>) {
  const to = ROUTES[id]
  return <Link to={to} reloadDocument={isFullPageLink(to)} data-zone={id} {...rest} />
}

export default function Room403Hero(props: Props) {
  const { settings } = props
  const navigate = useNavigate()
  const mobile = useMobile()
  const [active, setActive] = useState<ZoneId | null>(null)
  const open = (id: ZoneId) => {
    const to = ROUTES[id]
    if (isFullPageLink(to)) window.location.assign(to)
    else navigate(to)
  }
  const parts = settings.homeHeroTitle.split(/(['’])/)
  const title = parts.map((part, i) => (part === "'" || part === '’' ? <i key={i}>{part}</i> : part))
  const years = new Date().getFullYear() - FOUNDED_YEAR
  const label = (id: ZoneId, mobileList = false) => {
    const zone = ZONES.find((z) => z.id === id)!
    const { line, meta } = zoneCopy(id, props)
    return (
      <>
        <span className="r4-n"><em>{zone.n}</em>{id === 'door' && !mobileList && <span>지금 열림</span>}</span>
        <span className="r4-t">{zone.name}</span>
        <span className="r4-l">{line}</span>
        <span className="r4-m">{meta}</span>
      </>
    )
  }
  const hover = (id: ZoneId) => ({
    onMouseEnter: () => setActive(id),
    onMouseLeave: () => setActive(null),
    onFocus: () => setActive(id),
    onBlur: () => setActive(null),
  })

  return (
    <section id="opening" data-scene="opening" className="room403-hero" aria-label={settings.homeHeroTitle}>
      <div className="r4-wrap">
        <div className="r4-mtitle">
          <div className="r4-eb">광운대학교 컴퓨터 학술동아리 · {settings.recruitRoom}</div>
          <h1>{title}</h1>
          <p>{settings.homeHeroCopy}</p>
        </div>
        <div className="r4-sheet">
          <div className="r4-ticks-t" aria-hidden="true">{[1, 2, 3, 4, 5, 6].map((n) => <span key={n}>{n}</span>)}</div>
          <div className="r4-ticks-l" aria-hidden="true">{['A', 'B', 'C', 'D'].map((n) => <span key={n}>{n}</span>)}</div>
          <div className="r4-stage">
            <Room403Drawing active={active} mobile={mobile} onZone={setActive} onOpen={open} />
            <div className="r4-title">
              <div className="r4-eb">광운대학교 컴퓨터 학술동아리</div>
              <h1>{title}</h1>
              <p>{settings.homeHeroCopy}</p>
            </div>
            <p className="r4-hint">구역 이름에 마우스를 올리거나 키보드로 이동하면 해당 자리가 강조됩니다.</p>
            <nav className="r4-labels" aria-label="403호 구역">
              {ZONES.map((zone) => (
                <ZoneLink key={zone.id} id={zone.id} {...hover(zone.id)}
                  className={`r4-lab${zone.lab.side === 'l' ? ' rt' : ''}${zone.id === 'door' ? ' door' : ''}${active === zone.id ? ' on' : ''}`}
                  style={{ left: `${zone.lab.x / 12}%`, top: `${zone.lab.y / 6.6}%` }}>
                  {label(zone.id)}
                </ZoneLink>
              ))}
            </nav>
            <div className="r4-tblock" role="group" aria-label="도면 표제란">
              <div className="r4-r"><span>도면명</span><span><b>{settings.recruitRoom}</b> 동아리방</span></div>
              <div className="r4-r"><span>소속</span><span>광운대학교 컴퓨터 학술동아리</span></div>
              <div className="r4-r"><span>연혁</span><span>{FOUNDED_YEAR}년 창립 · {years}주년</span></div>
              <div className="r4-r"><span>현재</span><KstClock /></div>
              <Link className="r4-cta" to="/recruit">{settings.recruitCohort} 모집 <span>지원서 →</span></Link>
            </div>
          </div>
        </div>
        <div className="r4-mtb">
          <Link className="r4-btn" to="/recruit">{settings.recruitCohort} 모집 · 지원하기 <ArrowRight size={16} aria-hidden="true" /></Link>
        </div>
        <nav className="r4-list" aria-label="403호 구역 목록">
          {ZONES.map((zone) => (
            <ZoneLink key={zone.id} id={zone.id} className="r4-li" {...hover(zone.id)}>
              {label(zone.id, true)}
            </ZoneLink>
          ))}
        </nav>
      </div>
    </section>
  )
}
