import PageHeading from '../../components/PageHeading'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import NotFoundPage from '../../components/NotFoundPage'
import { findStudy } from './studies'
import { loadStudyChapters, loadStudyHtml } from './studyContent'
import { useAuth } from '../../contexts/useAuth'
import { useCineReveal } from '../../hooks/useSceneProgress'
import MembersGate, { AuthCheckFailed } from '../../components/MembersGate'
import { dismissToast, showToast } from '../../components/common/Toast'
import { completeStudyPractice, mergeStudyCourseProgress, setStudyChapterCompletion, type CourseProgress } from '../../services/studyCourseProgressApi'
import { useCourseProgress, useSaveCourseProgress } from './progress/useCourseProgress'
import { hasCoursePractice } from './practice/coursePracticeIds'
import { studyOutline } from './studyOutline'
import { initStudyPage } from './studyDemos'
import { initPlayground } from './playground'
import StepReaderUi from './ChapterProblemCards'
import { useStepReader } from './stepReader'
import { useReader, useReaderSettings } from './reader'
import { useCalm } from '../../hooks/useCalm'
import type { PageLang } from './playground/classify'
import './study.css'
import './exercises/exercises.css'
import './playground/playground.css'

function legacyChapters(id: string, progressKey: string) {
  try {
    if (localStorage.getItem(`${progressKey}:imported`)) return []
    const saved = JSON.parse(localStorage.getItem(progressKey) || '{}')
    if (!saved || typeof saved !== 'object') return []
    return studyOutline[id].filter(({ id: chapter }) => saved[chapter] === true).map(({ id: chapter }) => chapter)
  } catch {
    return []
  }
}

function StudyBody({ id, studentId }: { id: string; studentId: string }) {
  const study = findStudy(id)!
  // Markup per study id; null while the (lazy) fragment is loading or failed.
  const [loaded, setLoaded] = useState<{ id: string; html: string } | null>(null)
  const [failed, setFailed] = useState(false)
  const progress = useCourseProgress(studentId, id)
  const { isError: progressUnavailable, isFetching: loadingProgress, refetch: refetchProgress } = progress
  const saveProgress = useSaveCourseProgress(studentId)
  const [legacy, setLegacy] = useState(() => legacyChapters(id, study.progressKey))
  const [savingProgress, setSavingProgress] = useState(false)
  const layoutRef = useRef<HTMLDivElement>(null)
  const studyPage = useRef<ReturnType<typeof initStudyPage> | null>(null)
  const changeChapter = useRef<(chapter: string, completed: boolean) => void>(() => {})
  const navigate = useNavigate()
  const location = useLocation()
  const html = loaded?.id === id ? loaded.html : null
  const [readerSettings, setReaderSettings] = useReaderSettings()
  const reader = useReader(layoutRef, !!html)
  const calm = useCalm()
  const step = useStepReader(layoutRef, !!html, id, calm)
  const doneChapters = useMemo(() => new Set(progress.data?.chapters ?? []), [progress.data])
  useCineReveal(html)
  // A fresh { __html } object on every render makes React 19 assign innerHTML again, which would wipe what initStudyPage added (demos, circuits).
  // The lessons' own crumb has no data-path, which the terminal theme prints as the prompt's directory.
  const markup = useMemo(() => (html ? { __html: html.replace('class="cine-hud page-crumb"', `class="cine-hud page-crumb" data-path="/study/${id}"`) } : null), [html, id])

  useEffect(() => {
    let cancelled = false
    loadStudyHtml(id).then(
      (html) => { if (!cancelled) setLoaded({ id, html }) },
      () => { if (!cancelled) setFailed(true) },
    )
    return () => { cancelled = true }
  }, [id])

  async function saveChange(action: () => Promise<CourseProgress>) {
    setSavingProgress(true)
    try {
      saveProgress(await action())
      return true
    } catch {
      showToast({ message: '진도를 저장하지 못했습니다. 다시 시도해 주세요.', tone: 'error' })
      return false
    } finally {
      setSavingProgress(false)
    }
  }

  const markChapter = (chapter: string, completed: boolean) => saveChange(() => setStudyChapterCompletion(id, chapter, completed))
  // A correct inline answer is saved like one on the practice page; the next answer retries a failed save.
  async function passQuestion(questionId: string) {
    try {
      saveProgress(await completeStudyPractice(id, questionId))
    } catch {
      showToast({ message: '푼 문제를 저장하지 못했습니다. 다시 시도해 주세요.', tone: 'error' })
    }
  }

  useEffect(() => {
    changeChapter.current = (chapter, completed) => {
      // Disable immediately so rapid pointer or keyboard actions can't start a concurrent write.
      studyPage.current?.setProgress(progress.data?.chapters ?? [], true)
      void saveChange(() => setStudyChapterCompletion(id, chapter, completed))
    }
  })

  useEffect(() => {
    if (!html || !layoutRef.current) return
    const mounted = initStudyPage(layoutRef.current, (chapter, completed) => changeChapter.current(chapter, completed))
    studyPage.current = mounted
    return () => {
      studyPage.current = null
      mounted.dispose()
    }
  }, [html])

  useEffect(() => {
    studyPage.current?.setProgress(progress.data?.chapters ?? [], !progress.isSuccess || savingProgress)
  }, [html, progress.data, progress.isSuccess, savingProgress])

  useEffect(() => {
    if (!progressUnavailable || loadingProgress) return
    const notice = showToast({
      message: '계정 진도를 불러오지 못했습니다.',
      tone: 'error',
      duration: 0,
      action: { label: '다시 불러오기', onClick: () => void refetchProgress() },
    })
    return () => dismissToast(notice)
  }, [progressUnavailable, loadingProgress, refetchProgress])

  async function importLegacy() {
    if (!await saveChange(() => mergeStudyCourseProgress(id, legacy))) return
    try { localStorage.setItem(`${study.progressKey}:imported`, '1') } catch { /* The original remains available if storage is blocked. */ }
    setLegacy([])
  }

  // A link from quick search (/study/c#pointer) arrives before the lesson markup exists, so the browser cannot scroll to it,
  // and the target may sit in a chapter that is not on screen: show that chapter first.
  useEffect(() => {
    if (!html || !location.hash || /^#(code-\d+|pg=)/.test(location.hash)) return
    // A hand-typed hash such as "#%E0%A4%A" is not valid percent-encoding: decodeURIComponent throws. Look the id up as written then.
    let anchor = location.hash.slice(1)
    try {
      anchor = decodeURIComponent(anchor)
    } catch {
      // Not decodable.
    }
    step.reveal(location.hash)
    const go = () => document.getElementById(anchor)?.scrollIntoView()
    // A frame later: the route's scroll-to-top effect runs after this one when the lesson is already cached.
    const frame = requestAnimationFrame(go)
    // The playgrounds and code blocks above the chapter are built after the markup lands and push it down.
    // Keep the chapter in place while the page settles, and stop the moment the reader takes over.
    const layout = layoutRef.current
    const settle = typeof ResizeObserver === 'undefined' || !layout ? null : new ResizeObserver(go)
    const stop = () => {
      settle?.disconnect()
      window.clearTimeout(limit)
      for (const type of ['wheel', 'touchstart', 'keydown', 'pointerdown']) window.removeEventListener(type, stop)
    }
    const limit = window.setTimeout(stop, 3000)
    if (layout) settle?.observe(layout)
    for (const type of ['wheel', 'touchstart', 'keydown', 'pointerdown']) window.addEventListener(type, stop, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      stop()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `step.reveal` is stable; the key makes a repeated link to the same hash scroll again.
  }, [html, location.hash, location.key, step.reveal])

  // The playground calls the latest login handler without being re-created when the router state changes.
  const goLogin = useRef<(hash: string) => void>(() => {})
  useEffect(() => {
    goLogin.current = (hash) => navigate('/login', { state: { from: { pathname: location.pathname, search: location.search, hash } } })
  })

  // "직접 해보기": editors, runners and per-block saves for the code blocks. The login redirect returns to the same block.
  useEffect(() => (html && layoutRef.current ? initPlayground(layoutRef.current, { pageId: id as PageLang, owner: studentId || undefined, onLogin: (hash) => goLogin.current(hash) }) : undefined), [html, id, studentId])

  // Links to other /study pages inside the lesson go through the router instead of reloading the app. Modified and middle clicks keep the browser's behaviour.
  useEffect(() => {
    const root = layoutRef.current
    if (!html || !root) return
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const anchor = (event.target as Element).closest<HTMLAnchorElement>('a[href]')
      if (!anchor || !root.contains(anchor) || (anchor.target && anchor.target !== '_self') || anchor.hasAttribute('download')) return
      if (anchor.getAttribute('href')?.startsWith('#') || anchor.origin !== window.location.origin || !/^\/study(\/|$)/.test(anchor.pathname)) return
      event.preventDefault()
      navigate(`${anchor.pathname}${anchor.search}${anchor.hash}`)
    }
    root.addEventListener('click', onClick)
    return () => root.removeEventListener('click', onClick)
  }, [html, navigate])

  useEffect(() => {
    if (!html || !layoutRef.current) return
    let disposed = false
    let cleanup: (() => void) | undefined
    const root = layoutRef.current
    void import('./exercises/inline').then(({ initExerciseLinks }) => {
      if (!disposed) cleanup = initExerciseLinks(root, id, navigate)
    })
    return () => { disposed = true; cleanup?.() }
  }, [html, id, navigate])

  return (
    <div role="main" className="study-page cine-root" data-reader-size={readerSettings.size} data-reader-wide={readerSettings.wide || undefined}>
      <div className="study-back">
        <Link to="/study"><ArrowLeft size={14} aria-hidden="true" /> 스터디 자료</Link>
        <Link to={`/study/units/${id}`}>Unit 상세 · 평점</Link>
        {hasCoursePractice(id) && <Link className="study-back-practice" to={`/study/${id}/practice`}>실습 문제 풀기 <ArrowRight size={14} aria-hidden="true" /></Link>}
      </div>
      {legacy.length > 0 && <div className="study-progress-controls">
        <button type="button" className="apple-action-secondary" disabled={savingProgress} onClick={() => void importLegacy()}>이 브라우저의 내 진도 {legacy.length}개 가져오기</button>
      </div>}
      {markup ? (
        // Bundled server resource under backend/src/main/resources/study-lessons, never supplied by users.
        <>
          <StepReaderUi
            courseId={id} title={study.title} chapters={step.chapters} index={step.index} go={step.go} chapterOf={step.chapterOf}
            heroMeta={step.heroMeta} resume={step.resume} onDismissResume={step.clearResume} items={reader.items} settings={readerSettings} onSettings={setReaderSettings}
            done={doneChapters} practices={progress.data?.practices ?? []} progressReady={progress.isSuccess} progressFailed={progressUnavailable}
            saving={savingProgress} mark={markChapter} pass={(questionId) => void passQuestion(questionId)} calm={calm}
          />
          <div ref={layoutRef} className="study-layout" dangerouslySetInnerHTML={markup} />
        </>
      ) : (
        <p className="study-loading" role="status">{failed ? '자료를 불러오지 못했습니다. 새로고침해 주세요.' : '불러오는 중...'}</p>
      )}
    </div>
  )
}

/** A guest sees the subject and its chapter titles; the lesson itself stays out of the page. */
function StudyGuest({ id }: { id: string }) {
  const study = findStudy(id)!
  const [chapters, setChapters] = useState<string[] | null>(null)
  useEffect(() => {
    let cancelled = false
    loadStudyChapters(id).then((titles) => { if (!cancelled) setChapters(titles) }, () => { if (!cancelled) setChapters([]) })
    return () => { cancelled = true }
  }, [id])
  return (
    <div role="main" className="study-page">
      <div className="study-back">
        <Link to="/study"><ArrowLeft size={14} aria-hidden="true" /> 스터디 자료</Link>
      </div>
      <div className="mx-auto max-w-2xl px-4 py-6">
        <PageHeading className="text-3xl font-bold text-[var(--app-text)]">{study.title}</PageHeading>
        <p className="mt-1 text-sm text-[var(--app-muted)]">{study.subtitle}</p>
        {chapters && chapters.length > 0 && (
          <ol aria-label="목차" className="mt-6 list-none space-y-1.5 p-0">
            {chapters.map((title, i) => <li key={`${i}-${title}`} className="rounded-lg border border-[var(--app-hairline)] bg-[var(--app-surface)] px-4 py-2 text-sm font-semibold text-[var(--app-text)]">{title}</li>)}
          </ol>
        )}
        <MembersGate heading="h2" title="강의 본문은 동아리원만 볼 수 있어요">로그인하면 강의 본문과 예제, 실습 문제를 볼 수 있어요.</MembersGate>
      </div>
    </div>
  )
}

export default function StudyPage() {
  const { id } = useParams()
  const { user, loading, authError } = useAuth()
  if (!findStudy(id)) return <NotFoundPage />
  if (loading) return <div role="main" className="study-page"><p className="study-loading" role="status">불러오는 중...</p></div>
  if (!user && authError) return <div role="main" className="study-page"><AuthCheckFailed /></div>
  if (!user) return <StudyGuest key={id} id={id!} />
  return <StudyBody key={`${user.studentId}:${id}`} id={id!} studentId={String(user.studentId ?? '')} />
}
