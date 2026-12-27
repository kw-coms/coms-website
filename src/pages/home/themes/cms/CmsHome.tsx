import { useEffect, useRef } from 'react'
import { useCalm } from '../../../../hooks/useCalm'
import Wordmark from './Wordmark'
import { mountCompactOpening } from './film'
import { ArrowDown, ArrowRight, ArrowUpRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import RoomNowCard from '../../RoomNowCard'
import { isFullPageLink } from '../../../../utils/fullPageLink'
import { setHomeLayout } from '../../../../utils/homeLayout'
import { useOneScreen, type HomeEntry, type HomeGroup, type OneScreenProps } from '../oneScreen'

const GROUP_NAME: Record<HomeGroup['id'], { word: string; face: string }> = {
  activities: { word: 'Code', face: '0' },
  projects: { word: 'Make', face: '1' },
  about: { word: 'Share', face: '2' },
}

function Entry({ entry }: { entry: HomeEntry }) {
  return (
    <li data-id={entry.id}>
      <Link to={entry.to} reloadDocument={isFullPageLink(entry.to)}>
        <span><strong>{entry.label}</strong>{entry.note && <small>{entry.note}</small>}</span>
        <ArrowUpRight size={16} strokeWidth={1.6} aria-hidden="true" />
      </Link>
    </li>
  )
}

export default function CmsHome(props: OneScreenProps) {
  const { member, settings } = props
  const { lead, recruit, groups, today, tools } = useOneScreen(props)
  const ordered = lead === 'intro' ? [...groups.slice(1), groups[0]] : groups
  const isClubTitle = /^COM['’]s$/i.test(settings.homeHeroTitle.trim())
  const hero = useRef<HTMLElement>(null)
  const calm = useCalm()
  useEffect(() => {
    if (isClubTitle && !calm) return mountCompactOpening(hero.current!)
  }, [calm, isClubTitle])
  const recruitLabel = `${settings.recruitCohort} ${recruit.label}`.trim()

  return (
    <main className="cms-home theme-home" data-lead={lead} data-member={member || undefined}>
      <div className="cms-home__inner">
        <section ref={hero} className="cms-home__hero" id="opening" aria-label="COM’s 소개">
          <span>광운대학교 중앙 컴퓨터 학술동아리</span>
          <h1 aria-label={isClubTitle ? 'COM’s' : undefined}>{isClubTitle ? <Wordmark /> : settings.homeHeroTitle}</h1>
          <img className="cms-home__cube cms-cube-stage" src="/cms/000.webp" width="420" height="420" alt="" />
          <div className="cms-home__hero-bottom">
            <p>{settings.homeHeroCopy}</p>
            <button type="button" onClick={() => {
              window.scrollTo({ top: 0, behavior: 'instant' })
              setHomeLayout('scenes')
            }}>스크롤형 보기 <ArrowDown size={15} aria-hidden="true" /></button>
          </div>
        </section>

        <div className="cms-home__content">
          {!member && (
            <aside id="recruit" className="cms-home__recruit" aria-label="모집 안내">
              <Link to="/recruit-notice">{recruitLabel} <ArrowUpRight size={16} aria-hidden="true" /></Link>
              <Link to="/recruit" className="cms-home__apply">{recruit.canApply ? '지원하기' : '모집 알림 받기'} <ArrowRight size={16} aria-hidden="true" /></Link>
            </aside>
          )}
          {member && <section className="cms-home__today" aria-label="오늘"><ul>{today.map(entry => <Entry key={entry.id} entry={entry} />)}</ul></section>}
          <nav className="cms-home__groups" aria-label="동아리 페이지">
            {ordered.map(group => {
              const { word, face } = GROUP_NAME[group.id]
              return (
                <section key={group.id} className="cms-home__group" id={group.id}>
                  <h2 aria-label={word}>
                    <img src={`/cms/${face}-18.webp`} alt="" width="96" height="96" />
                    <span aria-hidden="true">{word.slice(1)}</span>
                  </h2>
                  <ul>{group.entries.map(entry => <Entry key={entry.id} entry={entry} />)}</ul>
                </section>
              )
            })}
          </nav>
          {member && (
            <aside className="cms-home__member" aria-label="부원 바로가기" id="members">
              <h2>부원 메뉴</h2>
              <ul>{tools.map(entry => <Entry key={entry.id} entry={entry} />)}</ul>
              <RoomNowCard />
            </aside>
          )}
        </div>
      </div>
    </main>
  )
}
