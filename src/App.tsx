import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Routes, Route, useNavigate, useLocation } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { listFonts } from './services/fontApi'
import { BUILT_IN_FONTS, buildFontFaceCss, fontFamilyValue, injectBuiltinFontStylesheet } from './services/fontPreferences'
import { useAuth } from './contexts/useAuth'
import PageFallback from './components/home/PageFallback'
import { showToast, ToastHost } from './components/common/Toast'
import { ConfirmHost } from './components/common/ConfirmDialog'
import RouteErrorBoundary from './components/common/RouteErrorBoundary'
import { chunkRecovery } from './pwaAutoUpdate'
import {
  ACCENT_STRENGTH_KEY,
  APPEARANCE_THEME_KEY,
  FONT_SELECTION_KEY,
  INTRO_STYLE_KEY,
  THEME_MODE_KEY,
  applyAppearanceTheme,
  forgetStoredValue,
  getStoredAccentStrength,
  getStoredAppearanceAccents,
  getStoredFontId,
  getStoredIntroStyle,
  getStoredThemeMode,
  getAccentTokens,
  getAppearanceAccent,
  normalizeHex,
  scrollToTopIfHere,
  storeAppearanceAccent,
  storeValue,
  type AppearanceTheme,
} from './utils/themeColors'
import { loadThemeStyles, startupTheme } from './utils/themeStyles'
import { ScrollToTop, RequireAuth, RequireAdmin } from './routes/guards'
import { useRouteDocumentTitle } from './hooks/useDocumentTitle'
import {
  LoginPage,
  SignupPage,
  NoticesPage,
  GatheringsPage,
  AlbumsPage,
  ClubRecordsPage,
  ClubCohortsPage,
  ArchivePage,
  CommunityPage,
  CommunityBookmarksPage,
  MemberIntrosPage,
  ClubChannelsPage,
  MemberProfilePage,
  RewardsPage,
  LegacyMemberProfileRedirect,
  AdminPage,
  SettingsPage,
  DuesPage,
  RecruitPage,
  RecruitNoticePage,
  SponsorsPage,
  PrivacyPage,
  UpdateNotesPage,
  EmailUnsubscribePage,
  RecruitAlertLinkPage,
  DrawPage,
  MeetingPollsPage,
  AttendancePage,
  RoomCheckInPage,
  RoomQrPage,
  BookingPage,
} from './routes/pageWrappers'
import GlobalNavigation from './components/GlobalNavigation'
import SectionTabs from './components/SectionTabs'
import BlueprintPageFrame from './components/BlueprintPageFrame'
import QuickSearch from './components/QuickSearch'
import SiteTour from './components/tour/SiteTour'
import AskWidget from './components/ask/AskWidget'
import AppearanceControl from './components/AppearanceControl'
import PerfNotice from './components/PerfNotice'
import ChannelsWelcome from './components/ChannelsWelcome'
import { retroWindowTitle } from './pages/home/themes/retro/windowTitles'
import HomeView from './pages/home/HomeView'
import { useSpotlight } from './hooks/useSpotlight'
import { claimUpdateNote, UPDATE_NOTES_PATH, UPDATE_NOTE_SEEN_KEY } from './updateNotes'
// Detail pages pull in the heavy activity-log / club-event / calendar sections.
// They are not the landing route, so lazy-load them out of the main bundle
// (App already wraps <Routes> in <Suspense fallback={<PageFallback />}>).
const NotFoundPage = lazy(() => import('./components/NotFoundPage'))
const AboutPage = lazy(() => import('./pages/home/detailPages').then((m) => ({ default: m.AboutPage })))
const ActivitiesDetailPage = lazy(() => import('./pages/home/detailPages').then((m) => ({ default: m.ActivitiesDetailPage })))
const ActivityLogPage = lazy(() => import('./pages/home/detailPages').then((m) => ({ default: m.ActivityLogPage })))
const ClubEventPage = lazy(() => import('./pages/home/detailPages').then((m) => ({ default: m.ClubEventPage })))
const WeeklyPage = lazy(() => import('./features/weekly/WeeklyPage'))
const MonthlyCalendarPage = lazy(() => import('./pages/home/detailPages').then((m) => ({ default: m.MonthlyCalendarPage })))
const AppsPage = lazy(() => import('./pages/home/detailPages').then((m) => ({ default: m.AppsPage })))
const WorkDetailPage = lazy(() => import('./pages/WorkDetailPage'))
const HackathonArchivePage = lazy(() => import('./pages/HackathonArchive'))
const ExternalOpportunitiesPage = lazy(() => import('./pages/ExternalOpportunities'))
const HackathonPage = lazy(() => import('./pages/Hackathon'))
const TeamProjectsPage = lazy(() => import('./pages/TeamProjects'))
const ClubFormsPage = lazy(() => import('./pages/ClubForms'))
const ContactPage = lazy(() => import('./pages/Contact'))
const OfficersPage = lazy(() => import('./pages/Officers'))
const StudyHubPage = lazy(() => import('./pages/study/StudyHubPage'))
const StudyGroupsPage = lazy(() => import('./pages/study/groups/StudyGroupsPage'))
const StudyGroupPage = lazy(() => import('./pages/study/groups/StudyGroupPage'))
const JudgeZone = lazy(() => import('./pages/study/exercises/JudgeZone'))
const AlgorithmPage = lazy(() => import('./pages/study/exercises/AlgorithmPage'))
const AlgorithmStatusPage = lazy(() => import('./pages/study/exercises/AlgorithmStatusPage'))
const ExternalAlgorithmPage = lazy(() => import('./pages/study/exercises/ExternalAlgorithmPage'))
const CtfCatalogPage = lazy(() => import('./pages/ctf/CtfCatalogPage'))
const CtfChallengePage = lazy(() => import('./pages/ctf/CtfChallengePage'))
const CtfLabLaunchPage = lazy(() => import('./pages/ctf/CtfLabLaunchPage'))
const CodingSettingsPage = lazy(() => import('./pages/study/exercises/CodingSettingsPage'))
const ClubBattlesPage = lazy(() => import('./pages/study/exercises/ClubBattlesPage'))
const ClubTournamentsPage = lazy(() => import('./pages/study/exercises/ClubTournamentsPage'))
const ClubProblemSetsPage = lazy(() => import('./pages/study/exercises/ClubProblemSetsPage'))
const ProblemAuthoringPage = lazy(() => import('./pages/study/exercises/ProblemAuthoringPage'))
const UnitPage = lazy(() => import('./pages/study/units/UnitPage'))
const PathPage = lazy(() => import('./pages/study/units/PathPage'))
const StudyPage = lazy(() => import('./pages/study/ChapterProblemsStudyPage'))
const CertificationPracticePage = lazy(() => import('./pages/study/practice/CertificationPracticePage'))
const PracticeListPage = lazy(() => import('./pages/study/exercises/PracticeListPage'))
const ProblemPage = lazy(() => import('./pages/study/exercises/ProblemPage'))
const ProjectsDetailPage = lazy(() => import('./pages/home/detailPages').then((m) => ({ default: m.ProjectsDetailPage })))

const IntroPlayback = lazy(() => import('./components/common/ComsIntro').then(({ IntroPlayback }) => ({ default: IntroPlayback })))

function announceUpdateNote() {
  const announce = () => {
    try {
      if (!claimUpdateNote(window.localStorage)) return
      showToast({
        message: '사이트가 업데이트됐어요',
        action: { label: '무엇이 바뀌었나 보기', to: UPDATE_NOTES_PATH },
        duration: 0,
      })
    } catch { /* Storage can be unavailable in restricted browsers. */ }
  }
  // Serialize the read and write when two tabs load the new build together.
  if (navigator.locks) void navigator.locks.request(UPDATE_NOTE_SEEN_KEY, announce).catch(announce)
  else announce()
}

const FONTS_QUERY_KEY = ['app-shell', 'fonts']

// A judge or CTF problem keeps its workspace (typed code, flag) when only the trailing view segment changes.
const pageKey = (pathname: string) => pathname.replace(/(.)\/$/, '$1').replace(/^(\/study\/(?:algorithms\/[1-9]\d*|ctf\/[^/]+))\/(?:submit|status|solvers|reviews|help)$/, '$1')

function App() {
  useEffect(announceUpdateNote, [])
  const { user } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const page = pageKey(location.pathname)
  // A new version waits for this moment (chunkRecovery).
  useEffect(() => { chunkRecovery.pageChanged() }, [page])
  const [themeMode, setThemeMode] = useState(getStoredThemeMode)
  const [appearanceTheme, setAppearanceThemeNow] = useState(() => startupTheme.theme)
  // Load the preset's CSS first, then switch; only the latest pick wins if picks overlap.
  const themePick = useRef(0)
  const setAppearanceTheme = useCallback((next: AppearanceTheme) => {
    const pick = ++themePick.current
    void loadThemeStyles(next).then((ok) => {
      // Without its CSS the preset is not applied or stored; the current look stays.
      if (!ok || pick !== themePick.current) return
      // A pick is the member's choice even when it equals the stand-in on screen (standard after a failed load),
      // so store it here: setting the same state would not re-run the effect that stores it.
      startupTheme.degraded = false
      storeValue(APPEARANCE_THEME_KEY, next)
      setAppearanceThemeNow(next)
    })
  }, [])
  const [appearanceAccents, setAppearanceAccents] = useState(getStoredAppearanceAccents)
  const accentColor = appearanceAccents[appearanceTheme] ?? getAppearanceAccent(appearanceTheme, themeMode)
  const changeAccentColor = (value?: string) => {
    const color = value === undefined ? undefined : normalizeHex(value)
    setAppearanceAccents((current) => ({ ...current, [appearanceTheme]: color }))
    storeAppearanceAccent(appearanceTheme, color)
  }
  const [accentStrength, setAccentStrength] = useState(getStoredAccentStrength)
  const [introStyle, setIntroStyle] = useState(getStoredIntroStyle)
  const [introPreview, setIntroPreview] = useState(false)
  const introFocusRef = useRef<HTMLElement | null>(null)
  const introFocusFrame = useRef(0)
  const previewIntro = useCallback(() => {
    introFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setIntroPreview(true)
  }, [])
  const finishIntroPreview = useCallback(() => {
    const target = introFocusRef.current
    introFocusRef.current = null
    setIntroPreview(false)
    if (target) introFocusFrame.current = window.requestAnimationFrame(() => { if (target.isConnected) target.focus() })
  }, [])
  useEffect(() => () => window.cancelAnimationFrame(introFocusFrame.current), [])
  const [guestFontId, setGuestFontId] = useState(getStoredFontId)
  const routeAnnouncement = useRouteDocumentTitle()
  useSpotlight()

  const fontsQuery = useQuery({
    queryKey: FONTS_QUERY_KEY,
    queryFn: async () => {
      const data = await listFonts()
      return Array.isArray(data) ? data : []
    },
  })
  const fontsData = fontsQuery.data
  const activeFonts = useMemo(() => fontsData ?? [], [fontsData])

  useEffect(() => {
    const root = document.documentElement
    const mode = themeMode === 'dark' ? 'dark' : 'light'
    root.dataset.themeMode = mode
    applyAppearanceTheme(root, appearanceTheme)
    root.dataset.accentStrength = accentStrength
    // Pages stand straight on the page colour, so accent words are measured against it in every theme.
    const palette = getComputedStyle(root)
    const surfaces = ['--app-bg', '--app-surface', '--app-surface-soft', '--app-surface-elevated'].map((token) => palette.getPropertyValue(token).trim())
    for (const [property, value] of Object.entries(getAccentTokens(accentColor, mode, accentStrength, surfaces))) root.style.setProperty(property, value)
    const chromeColor = appearanceTheme === 'standard'
      ? (mode === 'dark' ? '#101114' : '#ffffff')
      : surfaces[0]
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', chromeColor)

    storeValue(THEME_MODE_KEY, mode)
    // A stand-in for a stored preset that failed to load must not replace the stored choice.
    if (!startupTheme.degraded) storeValue(APPEARANCE_THEME_KEY, appearanceTheme)
    storeValue(ACCENT_STRENGTH_KEY, accentStrength)
    storeValue(INTRO_STYLE_KEY, introStyle)
  }, [accentColor, appearanceTheme, themeMode, accentStrength, introStyle])

  useEffect(() => {
    if (typeof document === 'undefined') return undefined
    const styleId = 'site-font-faces'
    let styleEl = document.getElementById(styleId)
    if (!styleEl) {
      styleEl = document.createElement('style')
      styleEl.id = styleId
      document.head.appendChild(styleEl)
    }
    styleEl.textContent = buildFontFaceCss(activeFonts)
    return undefined
  }, [activeFonts])

  const combinedFonts = [...BUILT_IN_FONTS, ...activeFonts]
  const effectiveFontId = user ? (user.selectedBuiltinFontKey ?? user.selectedFontId) : guestFontId
  const selectedFont = combinedFonts.find((font) => String(font.id) === String(effectiveFontId))

  useEffect(() => {
    const root = document.documentElement
    // Site default is Pretendard (BUILT_IN_FONTS[0]) — the bare system stack
    // only ever showed on Windows as Malgun Gothic. A user's explicit pick
    // still overrides. Only the applied font's stylesheet is fetched (a custom
    // uploaded font isn't built-in and gets its @font-face from the effect above).
    const applied = selectedFont ?? BUILT_IN_FONTS[0]
    injectBuiltinFontStylesheet(applied.id)
    root.style.setProperty('--apple-font-family', fontFamilyValue(applied))
  }, [selectedFont])

  const handleGuestFontChange = (value) => {
    if (!value) {
      setGuestFontId(null)
      forgetStoredValue(FONT_SELECTION_KEY)
      return
    }
    if (String(value).startsWith('b:')) {
      setGuestFontId(value)
      storeValue(FONT_SELECTION_KEY, value)
      return
    }
    const id = Number(value)
    if (Number.isFinite(id) && id > 0) {
      setGuestFontId(id)
      storeValue(FONT_SELECTION_KEY, String(id))
    } else {
      setGuestFontId(null)
      forgetStoredValue(FONT_SELECTION_KEY)
    }
  }

  const openAccountSettings = () => {
    scrollToTopIfHere('/settings')
    navigate('/settings')
  }

  return (
    <>
    <Suspense fallback={<PageFallback />}>
      <a href="#main-content" className="coms-skip-link">본문으로 건너뛰기</a>
      {(introPreview || (location.pathname === '/' && introStyle !== 'off')) && <IntroPlayback home={location.pathname === '/'} introStyle={introStyle} preview={introPreview} onComplete={finishIntroPreview} />}
      <ScrollToTop />
      <GlobalNavigation />
      <SectionTabs />
      {/* Before the page: the keyboard and a screen reader meet it first. */}
      {location.pathname === '/' && <ChannelsWelcome />}
      <div key={page} id="main-content" tabIndex={-1} className={`coms-page-enter${location.pathname === '/' ? '' : ' coms-inner-page'}`} style={appearanceTheme === 'retro' ? { '--rs-page-title': JSON.stringify(retroWindowTitle(location.pathname)) } as React.CSSProperties : undefined}>
      <RouteErrorBoundary>
      <Routes location={location}>
        <Route path="/" element={<HomeView />} />
        <Route path="/contact" element={<ContactPage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/activities" element={<ActivitiesDetailPage />} />
        <Route path="/activity-log" element={<RequireAuth><ActivityLogPage /></RequireAuth>} />
        <Route path="/activity-events" element={<RequireAuth><ClubEventPage /></RequireAuth>} />
        <Route path="/activity-events/:id" element={<RequireAuth><ClubEventPage /></RequireAuth>} />
        <Route path="/monthly-calendar" element={<RequireAuth><MonthlyCalendarPage /></RequireAuth>} />
        <Route path="/weekly" element={<RequireAuth><WeeklyPage /></RequireAuth>} />
        <Route path="/attendance" element={<RequireAuth><AttendancePage /></RequireAuth>} />
        <Route path="/room/check-in" element={<RequireAuth><RoomCheckInPage /></RequireAuth>} />
        <Route path="/room/qr" element={<RequireAuth><RoomQrPage /></RequireAuth>} />
        <Route path="/booking" element={<RequireAuth><BookingPage /></RequireAuth>} />
        <Route path="/meet" element={<RequireAuth><MeetingPollsPage /></RequireAuth>} />
        <Route path="/meet/:id" element={<RequireAuth><MeetingPollsPage /></RequireAuth>} />
        <Route path="/albums" element={<AlbumsPage />} />
        <Route path="/albums/:id" element={<AlbumsPage />} />
        <Route path="/records" element={<ClubRecordsPage />} />
        <Route path="/cohorts" element={<ClubCohortsPage />} />
        <Route path="/cohorts/:generation" element={<ClubCohortsPage />} />
        <Route path="/gatherings" element={<RequireAuth><GatheringsPage /></RequireAuth>} />
        <Route path="/gatherings/:id" element={<RequireAuth><GatheringsPage /></RequireAuth>} />
        <Route path="/projects" element={<ProjectsDetailPage />} />
        <Route path="/study" element={<StudyHubPage />} />
        <Route path="/study/groups" element={<StudyGroupsPage />} />
        <Route path="/study/groups/:groupId" element={<RequireAuth><StudyGroupPage /></RequireAuth>} />
        <Route path="/groups" element={<StudyGroupsPage />} />
        <Route path="/groups/:groupId" element={<RequireAuth><StudyGroupPage /></RequireAuth>} />
        <Route element={<JudgeZone />}>
          <Route path="/study/algorithms" element={<AlgorithmPage />} />
          <Route path="/study/algorithms/settings" element={<CodingSettingsPage />} />
          <Route path="/study/algorithms/battles" element={<ClubBattlesPage />} />
          <Route path="/study/algorithms/tournaments/:id?" element={<ClubTournamentsPage />} />
          <Route path="/study/algorithms/problem-sets" element={<ClubProblemSetsPage />} />
          <Route path="/study/algorithms/authoring" element={<ProblemAuthoringPage />} />
          <Route path="/study/algorithms/external" element={<ExternalAlgorithmPage />} />
          <Route path="/study/algorithms/status" element={<AlgorithmStatusPage />} />
          <Route path="/study/algorithms/:problemNumber/:view?" element={<ProblemPage />} />
          <Route path="/study/ctf" element={<CtfCatalogPage />} />
          <Route path="/study/ctf/:ref/lab" element={<RequireAuth><CtfLabLaunchPage /></RequireAuth>} />
          <Route path="/study/ctf/:ref/:view?" element={<CtfChallengePage />} />
        </Route>
        <Route path="/study/certifications" element={<CertificationPracticePage />} />
        <Route path="/study/certifications/:track" element={<CertificationPracticePage />} />
        <Route path="/study/units/:id" element={<UnitPage />} />
        <Route path="/study/paths/:id" element={<PathPage />} />
        <Route path="/study/:id" element={<StudyPage />} />
        <Route path="/study/:id/practice" element={<PracticeListPage />} />
        <Route path="/study/:id/practice/:problemId" element={<ProblemPage />} />
        <Route path="/apps" element={<AppsPage />} />
        <Route path="/hackathon" element={<HackathonArchivePage />} />
        <Route path="/opportunities" element={<ExternalOpportunitiesPage />} />
        <Route path="/hackathon/:eventId" element={<HackathonPage />} />
        <Route path="/officers" element={<RequireAuth><OfficersPage /></RequireAuth>} />
        <Route path="/forms" element={<RequireAuth><ClubFormsPage /></RequireAuth>} />
        <Route path="/forms/:id" element={<RequireAuth><ClubFormsPage /></RequireAuth>} />
        <Route path="/team-projects" element={<RequireAuth><TeamProjectsPage /></RequireAuth>} />
        <Route path="/team-projects/:programId" element={<RequireAuth><TeamProjectsPage /></RequireAuth>} />
        <Route path="/apps/:workId" element={<WorkDetailPage />} />
        <Route path="/draw" element={<DrawPage />} />
        <Route path="/sponsors" element={<SponsorsPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path={UPDATE_NOTES_PATH} element={<UpdateNotesPage />} />
        <Route path="/notifications/unsubscribe" element={<EmailUnsubscribePage />} />
        <Route path="/recruit/alerts/confirm" element={<RecruitAlertLinkPage kind="confirm" />} />
        <Route path="/recruit/alerts/unsubscribe" element={<RecruitAlertLinkPage kind="unsubscribe" />} />
        <Route path="/notices" element={<NoticesPage />} />
        <Route path="/notices/:id" element={<NoticesPage />} />
        <Route path="/resources" element={<ArchivePage />} />
        <Route path="/resources/:id" element={<ArchivePage />} />
        <Route path="/community" element={<RequireAuth><CommunityPage /></RequireAuth>} />
        <Route path="/community/bookmarks" element={<RequireAuth><CommunityBookmarksPage /></RequireAuth>} />
        <Route path="/community/members/:studentId" element={<LegacyMemberProfileRedirect />} />
        <Route path="/community/:id" element={<RequireAuth><CommunityPage /></RequireAuth>} />
        <Route path="/channels" element={<RequireAuth><ClubChannelsPage /></RequireAuth>} />
        <Route path="/members" element={<RequireAuth><MemberIntrosPage /></RequireAuth>} />
        <Route path="/members/:profileId" element={<RequireAuth><MemberProfilePage /></RequireAuth>} />
        <Route path="/rewards" element={<RequireAuth><RewardsPage /></RequireAuth>} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignupPage />} />
        <Route path="/admin" element={<RequireAdmin><AdminPage /></RequireAdmin>} />
        <Route path="/settings" element={<RequireAuth><SettingsPage /></RequireAuth>} />
        <Route path="/dues" element={<RequireAuth><DuesPage /></RequireAuth>} />
        <Route path="/recruit" element={<RecruitPage />} />
        <Route path="/recruit-notice" element={<RecruitNoticePage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
      <BlueprintPageFrame />
      </RouteErrorBoundary>
      </div>
      <AppearanceControl
        appearanceTheme={appearanceTheme}
        setAppearanceTheme={setAppearanceTheme}
        accentColor={accentColor}
        setAccentColor={changeAccentColor}
        resetAccentColor={() => changeAccentColor()}
        themeMode={themeMode}
        setThemeMode={setThemeMode}
        introStyle={introStyle}
        setIntroStyle={setIntroStyle}
        onPreviewIntro={previewIntro}
        accentStrength={accentStrength}
        setAccentStrength={setAccentStrength}
        activeFonts={combinedFonts}
        selectedFontId={effectiveFontId}
        onFontChange={handleGuestFontChange}
        fontSelectionLocked={Boolean(user)}
        onOpenAccountSettings={openAccountSettings}
      />
      {/* Client-side navigations are silent to screen readers; announce the new page title. */}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">{routeAnnouncement}</div>
      <PerfNotice />
      <ToastHost />
      <ConfirmHost />
    </Suspense>
    {/* Outside the page's Suspense: its shortcut answers while a page is still loading. */}
    <QuickSearch />
    <SiteTour />
    <AskWidget />
    </>
  )
}

export default App
