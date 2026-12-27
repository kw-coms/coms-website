import Wordmark from './Wordmark'
import FooterBottom from '../../../../components/FooterBottom'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useCalm } from '../../../../hooks/useCalm'
import { setHomeLayout } from '../../../../utils/homeLayout'
import { openAsk } from '../../../../components/ask/askObstacles'
import { useRecruit } from '../../kit/useHomeData'
import type { OneScreenProps } from '../oneScreen'
import { mountFilm, stops } from './film'

const chapters = [
  { name: 'Code', title: '같은 문제, 다른 풀이.', text: '파이썬과 알고리즘 스터디에서 각자 코드를 짜고, 같은 답을 낸 풀이도 실행 과정이 어떻게 다른지 비교합니다.', links: [['스터디 자료', '/study'], ['알고리즘 문제', '/study/algorithms'], ['스터디 모임', '/study/groups']] },
  { name: 'Make', title: '이 홈페이지도 부원들이 만들었어요.', text: '화면과 서버를 나눠 개발하고 서로의 코드를 검토합니다. 2026년 해커톤에서는 네 팀이 아이디어를 구현했어요.', links: [['프로젝트', '/projects'], ['부원 작품', '/apps'], ['해커톤', '/hackathon']] },
  { name: 'Share', title: '배운 것을 다음 사람에게.', text: '세미나에서는 풀이를, 컴스인의 밤에서는 선배들과 진로 이야기를 나눠요. 부원들이 쓴 글은 학술회지 제57호에 담겼습니다.', links: [['동아리 활동', '/activities'], ['수상 기록', '/records'], ['문의', '/contact']] },
]
const anchors: Record<string, number> = { about: 0, activities: 1, projects: 2, members: 3, recruit: 4 }

export default function CmsScroll({ settings, member, activity, latestNotice }: OneScreenProps) {
  const root = useRef<HTMLElement>(null)
  const calm = useCalm()
  const [current, setCurrent] = useState(0)
  const { hash } = useLocation()
  const { cohortState, recruit } = useRecruit(settings)
  const jump = useCallback((index: number, instant = false) => {
    const el = root.current
    if (!el) return
    const distance = el.offsetHeight - (el.firstElementChild?.clientHeight ?? innerHeight)
    window.scrollTo({ top: el.getBoundingClientRect().top + scrollY + distance * stops[index], behavior: calm || instant ? 'instant' : 'smooth' })
  }, [calm])
  useEffect(() => mountFilm(root.current!, calm, setCurrent), [calm])
  useEffect(() => {
    const target = anchors[hash.slice(1)]
    if (typeof target === 'number') jump(target, true)
  }, [hash, jump])

  return (
    <main className="cms-film theme-home" ref={root} aria-label="COM’s 소개">
      <div className="cms-pin">
        <div className="cms-cover" inert={current !== 0}>
          <h1 aria-label="COM’s"><Wordmark /></h1>
          <div className="cms-meta">
            <small>광운대학교 중앙 컴퓨터 학술동아리 · 1969</small>
            <p>배운 것을 만들고, 만든 것을 나눕니다.</p>
            <div className="cms-links">
              <Link to="/about">동아리 소개</Link>
              <Link to="/activities">{activity ? '다음 일정' : '활동 보기'}</Link>
              {!member && <Link className="cms-join-shortcut" to={recruit.canApply ? '/recruit' : '/recruit-notice'}>{recruit.canApply ? '지원하기' : '모집 안내'}</Link>}
              {member && <Link to={latestNotice ? '/notices/' + latestNotice.id : '/weekly'}>{latestNotice ? '최근 공지' : '이번 주'}</Link>}
              <button onClick={() => setHomeLayout('compact')}>한눈에 보기 ↗</button>
            </div>
          </div>
        </div>
        <div className="cms-cube-stage" aria-hidden="true">
          <img className="cms-cube" alt="" src="/cms/000.webp" fetchPriority="high" />
        </div>
        {chapters.map(({ name, title, text, links }, i) => (
          <section className={'cms-pass cms-' + name.toLowerCase()} key={name} inert={current !== i + 1} aria-label={name}>
            <h2 aria-label={name}><img width="720" height="720" src={'/cms/' + i + '-18.webp'} alt=""/><span aria-hidden="true">{name.slice(1)}</span></h2>
            <div className="cms-copy">
              <strong>{title}</strong><p>{text}</p>
              <div className="cms-links">{links.map(([label, path]) => <Link key={path} to={path}>{label} ↗</Link>)}</div>
            </div>
          </section>
        ))}
        <div className="cms-demo" aria-hidden="true">
          <span className="cms-tag">&lt;h1&gt;</span><b><Wordmark /></b><span className="cms-tag">&lt;/h1&gt;</span>
          <div className="cms-mini"><span>동아리</span><span>배움</span><span>멤버</span></div>
          <div className="cms-volume">학술회지 제57호</div>
        </div>
        <section className="cms-invite" inert={current !== 4}>
          <small>{cohortState}</small>
          <h2>함께 쓸 <br/>다음 한 줄.</h2>
          <p>광운대학교 학생이라면 전공과 경험에 관계없이 지원할 수 있어요.</p>
          <p>{[settings.recruitRoom, settings.recruitFee && '회비 ' + settings.recruitFee].filter(Boolean).join(' · ')}</p>
          <div className="cms-links">
            <Link className="cms-apply" to="/recruit-notice">모집 안내 →</Link>
            {recruit.canApply && <Link to="/recruit">지원하기</Link>}
            <button onClick={openAsk}>질문하기</button>
          </div>
        </section>
        <footer className="cms-legal" inert={current !== 4}>
          <button type="button" className="directory-open" popoverTarget="coms-site-directory">사이트맵 · 튜토리얼</button>
          <FooterBottom />
        </footer>
        <nav className="cms-steps" aria-label="홈 장면 이동">
          {['처음', 'Code', 'Make', 'Share', '모집'].map((name,i) =>
            <button key={name} onClick={() => jump(i)} aria-current={i === current ? 'step' : undefined}>{name}</button>)}
        </nav>
      </div>
    </main>
  )
}
