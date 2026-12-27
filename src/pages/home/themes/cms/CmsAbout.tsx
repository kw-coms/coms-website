import { useState, type ReactNode } from 'react'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import PageHeading from '../../../../components/PageHeading'
import NextSteps from '../../../../components/NextSteps'
import '../../../../styles/cms-about.css'

const stories = [
  {
    letter: 'C', word: 'Code', title: '같은 문제를, 다른 방법으로.',
    body: 'Python과 알고리즘 스터디에서 코드를 실행하고 서로의 풀이를 비교합니다. 왜 작동하는지 설명하는 과정까지 함께 배웁니다.',
    to: '/activities', label: '스터디와 활동 보기', image: '/cms/0-18.webp',
  },
  {
    letter: 'M', word: 'Make', title: '배운 것을, 실제로 작동하게.',
    body: '부원들이 동아리 웹사이트를 만들었고, 팀 프로젝트와 해커톤에서 아이디어를 서비스와 도구로 옮깁니다.',
    to: '/projects', label: '프로젝트 보기', image: '/cms/1-18.webp',
  },
  {
    letter: 'S', word: 'Share', title: '배운 것을, 다음 사람에게.',
    body: '세미나에서 풀이를 나누고 코드를 함께 읽습니다. 부원이 쓴 글은 2026년 1학기 학술회지 제57호로 엮었습니다.',
    to: '/apps', label: '부원 작품 보기', image: '/cms/2-18.webp',
  },
] as const

export default function CmsAbout({ numbers, photos }: { numbers: ReactNode; photos: ReactNode }) {
  const [active, setActive] = useState(0)
  const story = stories[active]

  return (
    <div className="about-story cms-about apple-detail-page theme-home">
      <main className="about-story__main apple-detail-main">
        <section className="about-story__hero page-section cms-about__hero">
          <div className="about-story__inner page-column cms-about__hero-inner">
            <div className="about-story__intro cms-about__lead">
              <p className="cms-about__eyebrow">KWANGWOON UNIVERSITY / EST. 1969</p>
              <PageHeading className="about-story__title cms-about__title">
                <span>배운 것을 만들고,</span><span>만든 것을 나눕니다.</span>
              </PageHeading>
              <p>COM’s는 광운대학교 중앙 컴퓨터 학술동아리입니다. 처음 쓰는 한 줄부터 팀이 함께 만든 결과까지, 서로 배우고 설명하며 기록합니다.</p>
              <div className="cms-about__actions">
                <Link to="/recruit" className="apple-action-primary about-story__button">함께하기 <ArrowRight size={17} aria-hidden="true" /></Link>
                <Link to="/activities">활동 기록 <ArrowUpRight size={17} aria-hidden="true" /></Link>
              </div>
            </div>
            <div className="cms-about__object">
              <div className="cms-about__object-stage" aria-hidden="true">
                <span className="cms-about__object-word">{story.word}</span>
                <img key={story.image} src={story.image} width="720" height="720" alt="" decoding="async" />
              </div>
              <nav className="cms-about__faces" aria-label="COM’s의 활동">
                {stories.map((item, index) => (
                  <button key={item.letter} type="button" onClick={() => setActive(index)}
                    onPointerEnter={() => setActive(index)} onFocus={() => setActive(index)} aria-pressed={active === index}
                    aria-controls="cms-about-focus">
                    <span>{item.letter}</span><strong>{item.word}</strong>
                  </button>
                ))}
              </nav>
              <div id="cms-about-focus" className="cms-about__focus" aria-live="polite">
                <span>0{active + 1} / 03</span>
                <strong>{story.title}</strong>
                <p>{story.body}</p>
                <Link to={story.to}>{story.label} <ArrowUpRight size={16} aria-hidden="true" /></Link>
              </div>
            </div>
          </div>
        </section>

        <section className="about-story__section cms-about__story" aria-labelledby="cms-about-story">
          <div className="about-story__inner">
            <div className="cms-about__story-head">
              <span>WHAT WE DO</span>
              <h2 id="cms-about-story">한 번의 질문이<br />다음 활동으로 이어집니다.</h2>
              <p>스터디에서 이해한 내용을 만들고, 함께 검토한 결과를 다시 기록합니다. 각 활동은 동아리 안에서 이어집니다.</p>
            </div>
            <ol className="cms-about__chapters">
              {stories.map((item, index) => (
                <li key={item.word}>
                  <span className="cms-about__chapter-no">0{index + 1}</span>
                  <strong>{item.word}</strong>
                  <div><h3>{item.title}</h3><p>{item.body}</p></div>
                  <Link to={item.to} aria-label={item.label}><ArrowUpRight size={22} aria-hidden="true" /></Link>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {numbers}
        {photos}
        <NextSteps steps={[
          { label: '지원하기', to: '/recruit' },
          { label: '스터디 보기', to: '/study' },
          { label: '해커톤 아카이브', to: '/hackathon' },
          { label: '협업 제안', to: '/contact' },
        ]} />
      </main>
    </div>
  )
}
