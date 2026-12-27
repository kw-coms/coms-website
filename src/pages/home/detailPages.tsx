import { lazy } from 'react'
import { useAppearanceTheme } from '../../utils/useAppearanceTheme'
import PageHeading from '../../components/PageHeading'
import { useQuery } from '@tanstack/react-query'
import { Link, useLocation } from 'react-router-dom'
import { ArrowRight, BookOpen, Check, Code2, GitPullRequest } from 'lucide-react'
import { activitiesDetailTopics, projectsDetailOutputs } from '../../data/homeContent'
import AppProjectCard from '../../components/apps/AppProjectCard'
import { listClubProjects } from '../../services/clubProjectApi'
import { workViewerKey } from '../../utils/workViewerKey'
import CompanionServicesSection from '../../components/home/CompanionServicesSection'
import ActivityLogSection from '../../features/activityLog/ActivityLogSection'
import ClubEventSection from '../../features/clubEvent/ClubEventSection'
import ActivityTimeline from '../../components/activities/ActivityTimeline'
import ClubCalendarSection from '../../features/clubCalendar/ClubCalendarSection'
import NextSteps, { type NextStep } from '../../components/NextSteps'
import { usePermissions } from '../../contexts/usePermissions'
import { useAuth } from '../../contexts/useAuth'
import { photoSrc, summerClubs, timelineEvents, timelinePhotos } from '../../data/activityTimeline'
import { canManageContent } from '../../utils/roleAccess'
import { useScrollReveal } from '../../hooks/useScrollReveal'
// The guest photo note reuses .act-guest-note; import it here so /about does not depend on ActivityTimeline's import.
import '../../components/activities/activities.css'
import { LearningStackVisual, ProjectLabVisual } from './HomeVisuals'

const CmsAbout = lazy(() => import('./themes/cms/CmsAbout'))
const CmsProjects = lazy(() => import('./themes/cms/CmsProjects'))

const ABOUT_ACTIVITIES = [
  { title: '세미나와 스터디', body: '프로그래밍 기초, 웹 개발, 알고리즘, Arduino를 함께 배우고 실습합니다.', to: '/activities', label: '활동 보기', icon: BookOpen },
  { title: '팀 프로젝트와 해커톤', body: '팀을 꾸려 웹 서비스와 앱을 만들고, 해커톤에서 아이디어를 구현합니다.', to: '/projects', label: '프로젝트 보기', icon: Code2 },
  { title: '코드 리뷰와 공유', body: '서로의 코드를 읽고 개선한 뒤, 완성한 결과물을 부원 작품에 공개합니다.', to: '/apps', label: '부원 작품 보기', icon: GitPullRequest },
]

const FOUNDED_YEAR = 1969
// Landscape 4:3 shots, so the grid stays even; the rest live on /activities.
const ABOUT_PHOTO_IDS = ['spring-opening', 'club-badminton', 'fall-mt', 'founding-group']

function AboutNumbers() {
  const numbers = [
    { label: '창립', value: `${FOUNDED_YEAR}년` },
    { label: '올해로', value: `${new Date().getFullYear() - FOUNDED_YEAR}주년` },
    { label: '2026년 주요 활동', value: `${timelineEvents.length}개` },
    { label: '여름방학 소모임', value: `${summerClubs.length}개` },
  ]
  return (
    <section className="about-story__section" aria-labelledby="about-numbers">
      <div className="about-story__inner">
        <h2 id="about-numbers">숫자로 보는 COM’s</h2>
        <dl className="about-story__numbers">
          {numbers.map(({ label, value }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  )
}

function AboutPhotos() {
  const { user, loading } = useAuth()
  const location = useLocation()
  const photos = timelinePhotos.filter((photo) => ABOUT_PHOTO_IDS.includes(photo.id))
  // A guest never gets the pictures, so no empty frames either; while a session is restored the frames hold the place.
  const slots = Boolean(user) || loading
  return (
    <section className="about-story__section" aria-labelledby="about-photos">
      <div className="about-story__inner">
        <div className="about-story__section-head">
          <h2 id="about-photos">2026년 활동 사진</h2>
          <Link to="/activities#timeline">활동 전체 보기 <ArrowRight size={14} aria-hidden="true" /></Link>
        </div>
        {/* Members' faces: nginx serves /member-media only to a signed-in session, so a guest gets no <img>. */}
        {!user && !loading && (
          <p className="act-guest-note" data-testid="about-photo-notice">
            부원 얼굴이 나온 사진이라 로그인한 부원에게만 보여요. <Link to="/login" state={{ from: location }}>로그인</Link>
          </p>
        )}
        {slots && <ul role="list" className="about-story__photo-grid">
          {photos.map((photo) => {
            const { src, srcSet } = photoSrc(photo)
            return (
              <li key={photo.id}>
                <figure>
                  <div className="about-story__photo" aria-hidden={user ? undefined : true}>
                    {user && <img src={src} srcSet={srcSet} sizes="(min-width: 800px) 18rem, 50vw" width={photo.width} height={photo.height} alt={photo.alt} loading="lazy" decoding="async" />}
                  </div>
                  <figcaption>{photo.caption}</figcaption>
                </figure>
              </li>
            )
          })}
        </ul>}
      </div>
    </section>
  )
}

export function AboutPage() {
  if (useAppearanceTheme() === 'cms') return <CmsAbout numbers={<AboutNumbers />} photos={<AboutPhotos />} />
  return (
    <div className="about-story apple-detail-page theme-home">
      <main className="about-story__main apple-detail-main">
        <section className="about-story__hero page-section">
          <div className="about-story__inner about-story__hero-grid page-column">
            <div className="about-story__intro">
              <PageHeading className="about-story__title"><span>함께 배우고,</span>{' '}<span>바로 만듭니다.</span></PageHeading>
              <p>COM’s는 광운대학교 중앙 컴퓨터 학술동아리입니다. 스터디에서 배운 것을 팀 프로젝트와 해커톤에서 직접 만들어 봅니다.</p>
              <Link to="/recruit" className="apple-action-primary about-story__button">지원하기 <ArrowRight size={17} aria-hidden="true" /></Link>
            </div>
            <section className="about-story__activities" aria-labelledby="about-activities">
              <h2 id="about-activities">COM’s에서 하는 일</h2>
              <ol role="list">
                {ABOUT_ACTIVITIES.map(({ title, body, to, label, icon: Icon }) => (
                  <li key={to}>
                    <Icon size={22} aria-hidden="true" />
                    <div>
                      <h3>{title}</h3>
                      <p>{body}</p>
                      <Link to={to}>{label} <ArrowRight size={14} aria-hidden="true" /></Link>
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          </div>
        </section>

        <AboutNumbers />
        <AboutPhotos />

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

/** What the club really did or made comes first and holds the page title; what the track is about follows in one part. */
function DetailStoryPage({ children, title, body, visual, topicsTitle, topics, nextSteps, className }: {
  children: React.ReactNode
  title: string
  body: string
  visual: React.ReactNode
  topicsTitle: string
  topics: string[]
  /** Links drawn after the last section. */
  nextSteps?: NextStep[]
  className: string
}) {
  useScrollReveal()
  return (
    <div className={`apple-detail-page ${className} theme-home relative min-h-screen bg-[var(--app-bg)] text-[var(--app-text)] selection:bg-[var(--app-accent-soft)] selection:text-[var(--app-text)]`}>
      <main className="apple-detail-main coms-detail relative overflow-hidden">
        {children}

        <section className="apple-detail-hero relative grid items-center gap-12 overflow-hidden bg-[var(--app-surface-soft)] px-5 py-16 lg:grid-cols-[1fr_0.88fr] lg:px-12">
          <div className="home-hero-surface absolute inset-0" />
          <div className="relative z-10 mx-auto max-w-3xl">
            <h2 className="coms-title mt-0">{title}</h2>
            <p className="coms-lede">{body}</p>
            {/* The spacing sits on wrappers: .coms-card-title and .coms-checklist set their own margins. */}
            <div className="mb-4 mt-8"><h3 className="coms-card-title">{topicsTitle}</h3></div>
            <ul className="coms-checklist">
              {topics.map((item) => (
                <li key={item}>
                  <span className="coms-checklist-mark"><Check size={15} strokeWidth={3} /></span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="relative z-10 mx-auto w-full max-w-xl">
            {visual}
          </div>
        </section>

        {nextSteps && <NextSteps steps={nextSteps} />}
      </main>
    </div>
  )
}

export function ActivitiesDetailPage() {
  const { permissions } = usePermissions()
  return (
    <DetailStoryPage
      title="배움이 매주 쌓이고, 서로에게 남습니다."
      body="정기 세미나, 분야별 스터디, 코드 리뷰, 작은 제작 과제가 이어집니다. 처음 시작하는 사람도 따라올 수 있습니다."
      visual={<LearningStackVisual title="Learning Stack" subtitle="Seminar · Study · Review" rows={['정기 세미나', '분야별 스터디', '코드 리뷰']} />}
      topicsTitle="활동에서 다루는 주제"
      topics={activitiesDetailTopics}
      nextSteps={[{ label: '신청·수요조사', to: '/forms' }, { label: '스터디 보기', to: '/study' }]}
      className="activities-page"
    >
      <ActivityTimeline actions={canManageContent(permissions) && (
        <Link to="/activity-log?write=1" state={{ back: '/activities' }} className="apple-action-primary inline-flex min-h-11 items-center px-4 text-sm">활동 올리기</Link>
      )} />
    </DetailStoryPage>
  )
}

export function ActivityLogPage() {
  return <ActivityLogSection />
}

export function ClubEventPage() {
  return <ClubEventSection />
}

export function MonthlyCalendarPage() {
  return <ClubCalendarSection />
}

export function AppsPage() {
  return <CompanionServicesSection />
}

const WORKS_SHOWN = 6

function RecentWorks() {
  const { user } = useAuth()
  const works = useQuery({ queryKey: ['projects-page', 'works', workViewerKey(user)], queryFn: listClubProjects })
  return (
    <section className="coms-sec coms-sec-top apps-directory page-section">
      <div className="coms-sec-inner page-column">
        <PageHeading action={<Link to="/apps" className="apple-action-secondary inline-flex min-h-11 items-center gap-2 px-4 text-sm">작품 모두 보기 <ArrowRight size={14} aria-hidden="true" /></Link>}>프로젝트</PageHeading>
        {works.isError && (
          <div className="mt-8 flex flex-wrap items-center gap-3" role="alert">
            <p className="text-sm font-medium text-[var(--app-muted)]">작품을 불러오지 못했습니다.</p>
            <button type="button" onClick={() => { void works.refetch() }} className="apple-action-secondary min-h-11 px-4 text-sm">다시 불러오기</button>
          </div>
        )}
        {works.isPending && <p role="status" className="mt-8 text-sm text-[var(--app-muted)]">작품을 불러오는 중...</p>}
        {works.data?.length === 0 && <p className="mt-8 text-sm text-[var(--app-muted)]">등록된 작품이 아직 없습니다.</p>}
        {works.data && works.data.length > 0 && (
          <div className="apps-grid mt-8">
            {works.data.slice(0, WORKS_SHOWN).map((work) => <AppProjectCard key={work.id} project={work} detailTo={`/apps/${work.id}`} />)}
          </div>
        )}
      </div>
    </section>
  )
}

export function ProjectsDetailPage() {
  if (useAppearanceTheme() === 'cms') return <CmsProjects />
  return (
    <DetailStoryPage
      className="projects-page"
      title="아이디어를 실제 서비스와 제작물로."
      body="동아리에서 쓰는 서비스, 교육용 실습, 웹 개발 결과물처럼 실제로 동작하는 것을 만듭니다. 기획부터 구현, 배포와 개선까지 팀으로 경험합니다."
      visual={<ProjectLabVisual title="Project Lab" subtitle="Prototype · Launch · Iterate" rows={['서비스 기획', '팀 구현', '배포와 개선']} />}
      topicsTitle="프로젝트가 남기는 결과물"
      topics={projectsDetailOutputs}
      nextSteps={[{ label: '지원하기', to: '/recruit' }, { label: '스터디 보기', to: '/study' }]}
    >
      <RecentWorks />
    </DetailStoryPage>
  )
}
