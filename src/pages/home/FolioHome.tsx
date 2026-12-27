import { Fragment } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight } from 'lucide-react'
import type { SiteSettings } from '../../services/siteSettingsApi'
import { listPublicNotices } from '../../services/noticeApi'
import { listAlbums, photoUrl, type AlbumSummary } from '../../services/albumApi'
import { useRecruitClock } from '../../hooks/useRecruitClock'
import { recruitState } from '../../utils/recruitState'
import RoomNowCard from './RoomNowCard'
import { useSiteLayout } from '../../utils/siteLayout'

// The home page of the folio theme (data-appearance-theme='folio'). Built from what a signed-out
// visitor can be shown: the site settings, the activity timeline, public notices and public albums.
// A block with nothing to show is not rendered, so there is never an empty box.

type Props = {
  member: boolean
  settings: SiteSettings
  activity: { title: string; days: number; live: boolean } | null
  recentActivity: { title: string; date: string } | null
}

const dateFormat = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', timeZone: 'Asia/Seoul' })

// An unparseable or missing date leaves the date out instead of throwing (Intl.format rejects NaN).
function shortDate(value?: string | null) {
  const time = value ? Date.parse(value) : NaN
  return Number.isFinite(time) ? dateFormat.format(time) : ''
}

const doing = [
  { title: '세미나와 스터디', body: '프로그래밍 기초, 웹 개발, 알고리즘, Arduino를 함께 배우고 실습합니다.', to: '/activities', label: '활동 보기' },
  { title: '팀 프로젝트와 해커톤', body: '팀을 꾸려 웹 서비스와 앱을 만들고, 해커톤에서 아이디어를 구현합니다.', to: '/projects', label: '프로젝트 보기' },
  { title: '코드 리뷰와 공유', body: '서로의 코드를 읽고 개선한 뒤, 완성한 결과물을 부원 작품에 공개합니다.', to: '/apps', label: '부원 작품 보기' },
]

const learning = [
  { to: '/study', title: '스터디 자료', note: '입문부터 분야별 강의와 지도' },
  { to: '/study/algorithms', title: '알고리즘 문제', note: '매일 한 문제, 제출하면 바로 채점' },
  { to: '/study/ctf', title: 'CTF 문제실', note: '웹·시스템·리버싱 분야별 연습' },
  { to: '/study/groups', title: '스터디 모임', note: '함께할 스터디를 찾거나 제안하기' },
]

function When({ days, live }: { days: number; live: boolean }) {
  return <>{live ? '진행 중' : days === 0 ? '오늘' : `D-${days}`}</>
}

export default function FolioHome({ member, settings, activity, recentActivity }: Props) {
  useRecruitClock(settings)
  const siteLayout = useSiteLayout()
  const recruit = recruitState(settings)
  const notices = useQuery({ queryKey: ['home', 'folio-notices'], queryFn: listPublicNotices, retry: false, refetchOnWindowFocus: false })
  const albums = useQuery({ queryKey: ['home', 'folio-albums'], queryFn: () => listAlbums(), retry: false, refetchOnWindowFocus: false })
  const latestNotice = (Array.isArray(notices.data) ? notices.data : [])[0] as { id: number | string; title: string; createdAt?: string } | undefined
  const covers = (albums.data ?? []).filter((album: AlbumSummary) => album.publicAlbum && album.coverPhotoId).slice(0, 4)

  const facts: [string, string][] = ([
    ['모집 기수', settings.recruitCohort],
    ['모집 기간', settings.recruitmentPeriod],
    ['회비', settings.recruitFee],
    ['동아리방', settings.recruitRoom],
  ] as [string, string][]).filter(([, value]) => value?.trim())

  const now: { key: string; label: string; title: string; meta: string; to: string }[] = []
  now.push({ key: 'recruit', label: '모집', title: recruit.label, meta: settings.recruitmentPeriod, to: '/recruit' })
  if (activity) now.push({ key: 'next', label: '다음 일정', title: activity.title, meta: activity.live ? '진행 중' : activity.days === 0 ? '오늘' : `D-${activity.days}`, to: '/activities#act-upcoming' })
  else if (recentActivity) now.push({ key: 'recent', label: '최근 활동', title: recentActivity.title, meta: shortDate(recentActivity.date), to: '/activities#timeline' })
  if (latestNotice) now.push({ key: 'notice', label: '공지', title: latestNotice.title, meta: shortDate(latestNotice.createdAt), to: `/notices/${encodeURIComponent(latestNotice.id)}` })
  if (covers[0]) now.push({ key: 'album', label: '사진첩', title: covers[0].title, meta: `사진 ${covers[0].photoCount}장`, to: `/albums/${covers[0].id}` })

  const aboutSection = (
    <section id="about" className="folio-home__section" aria-labelledby="folio-doing">
      <div className="folio-home__side">
        <p className="folio-home__label">동아리</p>
        <h2 id="folio-doing">COM’s에서 하는 일</h2>
      </div>
      <ol className="folio-home__rows">
        {doing.map((row, index) => (
          <li key={row.to}>
            <span className="folio-home__index" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
            <div><h3>{row.title}</h3><p>{row.body}</p></div>
            <Link to={row.to} aria-label={row.label}><ArrowRight size={17} aria-hidden="true" /></Link>
          </li>
        ))}
      </ol>
    </section>
  )

  const learnSection = (
    <section id="learn" className="folio-home__section" aria-labelledby="folio-learn">
      <div className="folio-home__side">
        <p className="folio-home__label">배움</p>
        <h2 id="folio-learn">배우고, 풀어 보기</h2>
        <p>강의와 문제는 동아리 활동의 한 갈래입니다. 배운 것을 바로 풀어 보며 익힙니다.</p>
      </div>
      <ul className="folio-home__rows">
        {learning.map((row) => (
          <li key={row.to}>
            <div><h3>{row.title}</h3><p>{row.note}</p></div>
            <Link to={row.to} aria-label={`${row.title} 열기`}><ArrowRight size={15} aria-hidden="true" /></Link>
          </li>
        ))}
      </ul>
    </section>
  )

  const photosSection = covers.length > 0 && (
      <section id="photos" className="folio-home__section folio-home__section--wide" aria-labelledby="folio-photos">
        <div className="folio-home__side">
          <p className="folio-home__label">사진첩</p>
          <h2 id="folio-photos">활동의 장면</h2>
          <Link to="/albums">사진첩 전체 보기<ArrowRight size={15} aria-hidden="true" /></Link>
        </div>
        <ul className="folio-home__photos">
          {covers.map((album: AlbumSummary) => (
            <li key={album.id}>
              <Link to={`/albums/${album.id}`}>
                <img src={photoUrl(album.coverPhotoId as number, 'thumb')} alt="" loading="lazy" decoding="async" width={480} height={360} />
                <span>{album.title}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
  )

  // The site layout decides which block of the home leads: 배움 first, or the photos first (works), else the club intro.
  const sections = siteLayout === 'learn' ? [learnSection, aboutSection, photosSection]
    : siteLayout === 'works' ? [photosSection, aboutSection, learnSection]
    : [aboutSection, learnSection, photosSection]

  return (
    <main className="folio-home theme-home">
      <div className="folio-home__inner">
        <header id="opening" className="folio-home__opening">
          <p className="folio-home__label">{settings.homeHeroTitle} / {settings.semesterLabel}</p>
          <h1>{settings.homeHeroCopy}</h1>
          <div className="folio-home__actions">
            <Link className="apple-action-primary" to="/recruit">{recruit.canApply ? '지원하기' : '모집 알림 받기'}<ArrowRight size={16} aria-hidden="true" /></Link>
            <Link className="apple-action-secondary" to="/activities">활동 둘러보기</Link>
          </div>
        </header>

        <section className="folio-home__now" aria-label="지금">
          <h2 className="folio-home__label">지금</h2>
          <ul>
            {now.map((item) => (
              <li key={item.key}>
                <Link to={item.to}>
                  <span className="folio-home__label">{item.label}</span>
                  <strong>{item.title}</strong>
                  {item.meta && <small>{item.key === 'next' && activity ? <When days={activity.days} live={activity.live} /> : item.meta}</small>}
                </Link>
              </li>
            ))}
          </ul>
        </section>

        {member && <RoomNowCard />}

        {sections.map((section, index) => <Fragment key={index}>{section}</Fragment>)}

        <section id="recruit" className="folio-home__section" aria-labelledby="folio-join">
          <div className="folio-home__side">
            <p className="folio-home__label">가입</p>
            <h2 id="folio-join">함께하려면</h2>
            <p>{settings.recruitHeadline}</p>
          </div>
          <div>
            {facts.length > 0 && (
              <dl className="folio-home__facts">
                {facts.map(([term, value]) => <div key={term}><dt>{term}</dt><dd>{value}</dd></div>)}
              </dl>
            )}
            <div className="folio-home__actions">
              <Link className="apple-action-primary" to="/recruit">{recruit.canApply ? '지원하기' : '모집 알림 받기'}<ArrowRight size={16} aria-hidden="true" /></Link>
              <Link className="apple-action-secondary" to="/recruit-notice">모집 공지 보기</Link>
            </div>
          </div>
        </section>
      </div>
    </main>
  )
}
