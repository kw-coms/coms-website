import { useState, useSyncExternalStore, type ComponentProps } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { projectDetails } from '../../../data/homeContent'
import type { SiteSettings } from '../../../services/siteSettingsApi'
import { isFullPageLink } from '../../../utils/fullPageLink'
import { useRoomPresence } from '../../../hooks/useRoomPresence'
import Room403Drawing from './Room403Drawing'
import { ZONES, routesFor, zoneName, type ZoneId } from './zones'
import { useRecruitClock } from '../../../hooks/useRecruitClock'
import { recruitState } from '../../../utils/recruitState'
import './room403.css'

type Props = {
  settings: SiteSettings
  settingsLoaded: boolean
  activity: { title: string; days: number; live: boolean } | null
  recentActivity: { title: string; date: string } | null
  member?: boolean
}

const FOUNDED_YEAR = 1969
// Below this the label columns no longer fit beside the drawing, so the list layout takes over.
const MOBILE = '(max-width: 1119px)'
const kstParts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'numeric' })

const subscribeMobile = (notify: () => void) => {
  const mq = window.matchMedia(MOBILE)
  mq.addEventListener('change', notify)
  return () => mq.removeEventListener('change', notify)
}
const useMobile = () => useSyncExternalStore(subscribeMobile, () => window.matchMedia(MOBILE).matches, () => false)

function termLabel() {
  const parts = Object.fromEntries(kstParts.formatToParts(new Date()).map((p) => [p.type, Number(p.value)]))
  const month = parts.month
  const first = month >= 3 && month <= 8
  const year = month <= 2 ? parts.year - 1 : parts.year
  return { year, term: first ? 1 : 2, years: parts.year - FOUNDED_YEAR }
}

// The door shows "열림" only when the public settings loaded and say recruiting is on.
function isRecruitOpen(settings: SiteSettings, loaded: boolean) {
  const state = recruitState(settings)
  if (state.phase === 'legacy') return loaded && /모집\s*중|상시/.test(settings.recruitmentStatus) && !/마감|종료/.test(settings.recruitmentStatus)
  return loaded && state.canApply
}

// Only what the public site already knows is shown live (recruit settings, the activity timeline,
// the project list). Everything else stays a plain description of what the place is for.
function zoneCopy(id: ZoneId, { settings, activity, recentActivity, member }: Props): { line: string; meta: string } {
  switch (id) {
    case 'board':
      return { line: '공지가 붙는 벽', meta: member ? '공지 · 커뮤니티' : '공지는 누구나 · 커뮤니티는 로그인' }
    case 'circuit':
      return { line: '회로 Lab', meta: '브라우저에서 아두이노 회로 실습' }
    case 'study':
      return { line: '스터디와 입문 자료', meta: '함께할 스터디 찾기' }
    case 'project':
      return { line: projectDetails[0].title, meta: '프로젝트 소개' }
    case 'events':
      if (activity) return { line: activity.title, meta: `다음 일정 · ${activity.live ? '진행 중' : activity.days === 0 ? '오늘' : `D-${activity.days}`}` }
      if (recentActivity) return { line: recentActivity.title, meta: '최근 활동' }
      return { line: '활동 일정과 기록', meta: '세미나 · 행사 · 해커톤' }
    case 'door':
      if (member) return { line: '403호 예약 · 장비 대여', meta: '예약·대여 · 회원 도구' }
      return { line: `${settings.recruitCohort} ${recruitState(settings).label}`, meta: `회비 ${settings.recruitFee} · ${settings.recruitRoom}` }
    default:
      return { line: '알고리즘 문제와 CTF', meta: '코드를 제출하면 바로 채점' }
  }
}

function ZoneLink({ id, routes, ...rest }: { id: ZoneId; routes: Record<ZoneId, string> } & Omit<ComponentProps<typeof Link>, 'to' | 'reloadDocument'>) {
  const to = routes[id]
  return <Link to={to} reloadDocument={isFullPageLink(to)} data-zone={id} {...rest} />
}

export default function Room403Hero(props: Props) {
  const { settings, member = false } = props
  useRecruitClock(settings)
  const routes = routesFor(member)
  const room = useRoomPresence(member)
  const here = room.isError ? 0 : room.data?.count ?? 0
  const navigate = useNavigate()
  const mobile = useMobile()
  const [hovered, setHovered] = useState<ZoneId | null>(null)
  const [focused, setFocused] = useState<ZoneId | null>(null)
  const active = hovered ?? focused
  const open = (id: ZoneId) => {
    const to = routes[id]
    if (isFullPageLink(to)) window.location.assign(to)
    else navigate(to)
  }
  const title = settings.homeHeroTitle.split(/(['’])/).map((part, i) => (part === "'" || part === '’' ? <i key={i}>{part}</i> : part))
  const fit = Math.min(1, Math.max(0.3, 8 / Math.max(1, Array.from(settings.homeHeroTitle).length)))
  const { year, term, years } = termLabel()
  const recruiting = !member && isRecruitOpen(settings, props.settingsLoaded)
  const label = (id: ZoneId, list = false) => {
    const zone = ZONES.find((z) => z.id === id)!
    const { line, meta } = zoneCopy(id, props)
    return (
      <>
        <span className="r4-n"><em>{zone.n}</em>{id === 'door' && !list && recruiting && <span>지금 열림</span>}{id === 'door' && member && here > 0 && <span>지금 {here}명</span>}</span>
        <span className="r4-t">{zoneName(zone, member)}</span>
        <span className="r4-l">{line}</span>
        {!list && <span className="r4-m">{meta}</span>}
      </>
    )
  }
  const hover = (id: ZoneId) => ({
    onMouseEnter: () => setHovered(id),
    onMouseLeave: () => setHovered(null),
    onFocus: () => setFocused(id),
    onBlur: () => setFocused((current) => (current === id ? null : current)),
  })
  const canApply = recruitState(settings).canApply
  const apply = canApply ? `${settings.recruitCohort} 모집` : `${settings.recruitCohort} 모집 알림`

  return (
    <div className="r4-wrap">
      <div className="r4-sheet">
        {!mobile && <div className="r4-ticks-t" aria-hidden="true">{[1, 2, 3, 4, 5, 6].map((n) => <span key={n}>{n}</span>)}</div>}
        {!mobile && <div className="r4-ticks-l" aria-hidden="true">{['A', 'B', 'C', 'D'].map((n) => <span key={n}>{n}</span>)}</div>}
        <div className="r4-stage">
          <Room403Drawing active={active} mobile={mobile} recruiting={recruiting} routes={routes} onZone={setHovered} onOpen={open} />
          <div className="r4-title">
            <div className="r4-eb">광운대학교 컴퓨터 학술동아리{mobile && ` · ${settings.recruitRoom}`}</div>
            <h1 aria-label={settings.homeHeroTitle} style={{ '--fit': fit } as React.CSSProperties}>{title}</h1>
            <p>{settings.homeHeroCopy}</p>
          </div>
          {!mobile && (
            <>
              <p className="r4-hint">구역을 고르면 해당 활동으로 이동합니다.</p>
              <nav className="r4-labels" aria-label="403호 구역">
                {ZONES.map((zone) => (
                  <ZoneLink key={zone.id} id={zone.id} routes={routes} {...hover(zone.id)}
                    className={`r4-lab${zone.lab.side === 'r' ? ' rt' : ''}${zone.id === 'door' ? ' door' : ''}${active === zone.id ? ' on' : ''}`}
                    style={{ left: `${zone.lab.x / 12}%`, top: `${zone.lab.y / 6.6}%` }}>
                    {label(zone.id)}
                  </ZoneLink>
                ))}
              </nav>
              <div className="r4-tblock" role="group" aria-label="도면 표제란">
                <div className="r4-r"><span>도면명</span><span><b>{settings.recruitRoom}</b> 동아리방</span></div>
                <div className="r4-r"><span>소속</span><span>광운대학교 컴퓨터 학술동아리</span></div>
                <div className="r4-r"><span>연혁</span><span>{FOUNDED_YEAR}년 창립 · {years}주년</span></div>
                <div className="r4-r"><span>학기</span><span>{year}학년도 {term}학기</span></div>
                <div className="r4-cta-row">
                  <Link className="r4-cta" to={member ? '/study/groups' : '/recruit'}>{member ? '스터디 모임' : apply} <span>{member ? '찾아보기 →' : canApply ? '지원서 →' : '신청 →'}</span></Link>
                  <Link className="r4-notice" to={member ? '/notices' : '/recruit-notice'}>{member ? '공지' : '모집 공지'}</Link>
                </div>
                {!member && <p className="r4-period">모집 기간 {settings.recruitmentPeriod}</p>}
              </div>
            </>
          )}
        </div>
      </div>
      {mobile && (
        <>
          <div className="r4-mtb">
            <Link className="r4-btn" to={member ? '/study/groups' : '/recruit'}>{member ? '스터디 모임 찾아보기' : `${apply} · ${canApply ? '지원하기' : '알림 받기'}`} <ArrowRight size={16} aria-hidden="true" /></Link>
            <Link className="r4-btn-sub" to={member ? '/notices' : '/recruit-notice'}>{member ? '공지' : '모집 공지'}</Link>
            {!member && <p className="r4-period">모집 기간 {settings.recruitmentPeriod}</p>}
          </div>
          <nav className="r4-list" aria-label="403호 구역 목록">
            {ZONES.map((zone) => (
              <ZoneLink key={zone.id} id={zone.id} routes={routes} className={`r4-li${active === zone.id ? ' on' : ''}`} {...hover(zone.id)}>
                {label(zone.id, true)}
              </ZoneLink>
            ))}
          </nav>
        </>
      )}
    </div>
  )
}
