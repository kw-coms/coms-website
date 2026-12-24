import { type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useCalm } from '../../../../hooks/useCalm'
import { isFullPageLink } from '../../../../utils/fullPageLink'
import RoomNowCard from '../../RoomNowCard'
import { useOneScreen, type HomeEntry, type OneScreenProps } from '../oneScreen'
import { COMPUTER, HOME_ICONS } from './homeIcons'
import { Px, Wordmark } from './pixel'

// The one-screen home of the retro theme: a tidy desktop with every window already open. The scroll home (RetroScroll) is the
// guided tour of the same desktop; this one is for finding the way, so each entry is one click away.
// The title bars carry no minimise or close buttons because these windows do neither.

function Pane({ id, title, className = '', children }: { id: string; title: string; className?: string; children: ReactNode }) {
  return (
    <section id={id} className={`rs-win rs-pane-home ${className}`} aria-labelledby={`${id}-h`}>
      <div className="rs-win__bar"><h2 id={`${id}-h`}>{title}</h2></div>
      <div className="rs-win__body">{children}</div>
    </section>
  )
}

function Tiles({ items, label }: { items: HomeEntry[]; label: string }) {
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

export default function RetroHome(props: OneScreenProps) {
  const { member, settings } = props
  const calm = useCalm()
  const { lead, recruit, groups, today, tools } = useOneScreen(props)
  const title = settings.homeHeroTitle

  return (
    <main className="rs-scroll rs-home theme-home" data-lead={lead} data-member={member || undefined} data-motion={calm ? undefined : 'on'}>
      <div className="rs-wall" aria-hidden="true"><i /><i /><i /><b /></div>
      <div className="rs-crt" aria-hidden="true" />
      <div className="rs-home__desk">
        <header id="opening" className="rs-home__brand">
          <h1>{/^COM['’]s$/i.test(title.trim()) ? <><Wordmark /><span className="rs-sr">{title}</span></> : title}</h1>
          <p>{settings.homeHeroCopy}</p>
        </header>

        {member ? (
          <Pane id="rs-today" title="오늘" className="rs-home__side">
            <Tiles label="오늘 볼 것" items={today} />
            <RoomNowCard />
          </Pane>
        ) : (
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
            <Tiles items={tools} label="부원 바로가기" />
          </Pane>
        )}

        {groups.map((item, index) => (
          <Pane key={item.id} id={item.id} title={item.title} className={index === 0 ? 'rs-home__lead' : ''}>
            {lead === 'works' && index === 0 && <img src="/site-layout-lab.jpg" width="1152" height="591" decoding="async" alt="COM’s 회로 Lab에서 아두이노와 LED 회로를 연결한 화면" />}
            <Tiles items={item.entries} label={item.title} />
          </Pane>
        ))}
      </div>
    </main>
  )
}
