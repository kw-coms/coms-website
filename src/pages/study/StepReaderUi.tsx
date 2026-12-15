import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ArrowRight, Check, ListTree, Undo2, X } from 'lucide-react'
import ReaderControls from './ReaderControls'
import type { ReaderSettings, TocItem } from './reader'
import type { StepChapter, GoOptions } from './stepReader'
import { hasCoursePractice } from './practice/coursePracticeIds'
import { formatMinutes, TIER_LABELS, UNITS } from './units'

const ChapterQuestions = lazy(() => import('./practice/ChapterQuestions'))
const CourseComplete = lazy(() => import('./CourseComplete'))

type Props = {
  courseId: string
  title: string
  chapters: StepChapter[]
  index: number
  go: (index: number, options?: GoOptions) => void
  chapterOf: (hash: string) => number
  /** Mount point at the end of the lesson's title block, for the course facts. */
  heroMeta: HTMLElement | null
  resume: StepChapter | null
  onDismissResume: () => void
  items: TocItem[]
  settings: ReaderSettings
  onSettings: (patch: Partial<ReaderSettings>) => void
  /** Chapter ids the account has finished. */
  done: ReadonlySet<string>
  /** Question ids the account has answered. */
  practices: readonly string[]
  progressReady: boolean
  progressFailed: boolean
  saving: boolean
  mark: (chapterId: string, completed: boolean) => Promise<boolean>
  pass: (questionId: string) => void
  calm: boolean
}

type Achievement = { chapter: StepChapter; position: number; count: number; total: number; last: boolean }

const ACHIEVE_MS = 1300
const ACHIEVE_CALM_MS = 900

function Segments({ chapters, index, done, onPick, fresh }: { chapters: StepChapter[]; index: number; done: ReadonlySet<string>; onPick?: (i: number) => void; fresh?: string }) {
  // WCAG 1.4.13: Escape hides the chapter-name tooltip without moving the pointer or focus. It comes back on the next
  // hover of a segment (pointerover bubbles from each button; its own tooltip is part of the button, so reading it does
  // not count) or focus. The tooltip itself can be hovered (study.css), so it stays while the pointer reads it.
  const [quiet, setQuiet] = useState(false)
  useEffect(() => {
    if (!onPick) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setQuiet(true) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onPick])
  const wake = () => setQuiet(false)
  return <ol className="step-segs" data-tip-off={quiet || undefined} onPointerOver={wake} onFocus={wake}>
    {chapters.map((chapter, i) => {
      const isDone = done.has(chapter.id)
      const label = `${chapter.title}${isDone ? ', 완료' : ''}`
      return <li key={chapter.id}>
        {onPick
          ? <button type="button" className="step-seg" data-label={`${chapter.title}${isDone ? ' · 완료' : ''}`} aria-label={label} aria-current={i === index ? 'step' : undefined} data-done={isDone || undefined} data-fresh={chapter.id === fresh || undefined} onClick={() => onPick(i)} />
          : <span className="step-seg" data-done={isDone || undefined} data-fresh={chapter.id === fresh || undefined} />}
      </li>
    })}
  </ol>
}

/** Reading time, section count and the sections of a chapter, drawn into the two slots `opener()` in stepReader.ts leaves in the markup. */
function Opener({ chapter }: { chapter: StepChapter }) {
  return <>
    {createPortal(<p className="step-opener-eyebrow"><span>읽는 데 약 {chapter.minutes}분</span>{chapter.subs.length > 1 && <span>· 소절 {chapter.subs.length}개</span>}</p>, chapter.slots.head)}
    {chapter.subs.length > 1 && createPortal(
      <nav className="step-opener-subs" aria-label={`${chapter.title}에서 다루는 내용`}>
        <p>이 장에서</p>
        <ul>{chapter.subs.map((sub) => <li key={sub.id}><a href={`#${sub.id}`}>{sub.title}</a></li>)}</ul>
      </nav>, chapter.slots.intro)}
  </>
}

/** Course facts (chapters, time, level, prerequisites) in the lesson's title block. Every prerequisite is listed: some name a requirement (memory, disk) a reader must not miss. */
function CourseMeta({ courseId, total, host }: { courseId: string; total: number; host: HTMLElement | null }) {
  const unit = UNITS[courseId]
  if (!host || !unit) return null
  const facts: Array<[string, string[]]> = [['장', [`${total}개`]], ['예상 시간', [formatMinutes(unit.minutes)]], ['난이도', [TIER_LABELS[unit.tier]]], ['선수 과정', unit.prerequisites.length ? unit.prerequisites : ['없음']]]
  return createPortal(<dl className="hero-meta">{facts.map(([term, values]) => <div key={term}><dt>{term}</dt>{values.map((value) => <dd key={value}>{value}</dd>)}</div>)}</dl>, host)
}

/** Sticky "이 장의 구성" in the empty margin of wide screens (CSS hides it below 1400px); follows the section being read. */
function ChapterOutline({ chapter, onGo }: { chapter: StepChapter; onGo: (id: string) => void }) {
  const [active, setActive] = useState('')
  // Only while the stepper is stuck under the site bar: at the top of the page the back links and the hero fill that space.
  const [stuck, setStuck] = useState(false)
  useEffect(() => {
    let frame = 0
    const update = () => {
      frame = 0
      const stepper = document.querySelector<HTMLElement>('.study-stepper')
      const bar = stepper?.getBoundingClientRect()
      setStuck(!!stepper && !!bar && bar.top <= (parseFloat(getComputedStyle(stepper).top) || 0) + 2)
      const line = window.innerHeight * 0.3
      let at = ''
      for (const sub of chapter.subs) {
        const node = document.getElementById(sub.id)
        if (node && node.getBoundingClientRect().top <= line) at = sub.id
      }
      setActive(at)
    }
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update) }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    // The 30% line moves with the viewport height: a resize re-marks the section without a scroll.
    window.addEventListener('resize', onScroll)
    return () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); cancelAnimationFrame(frame) }
  }, [chapter])
  if (chapter.subs.length < 2) return null
  return <nav className="step-outline" aria-label="이 장의 구성" data-stuck={stuck || undefined}>
    <p>이 장의 구성</p>
    <ol>{chapter.subs.map((sub) => <li key={sub.id}><a href={`#${sub.id}`} aria-current={sub.id === active ? 'location' : undefined} onClick={(e) => { e.preventDefault(); onGo(sub.id) }}>{sub.title}</a></li>)}</ol>
  </nav>
}

/**
 * Everything the step reader draws around the lesson: the slim stepper at the top of the page, the 목차 sheet, the "chapter finish"
 * block (확인 문제, 실습 카드, 다 읽었어요) portalled into the end of each chapter, and the short achievement moment.
 */
export default function StepReaderUi(props: Props) {
  const { courseId, title, chapters, index, go, chapterOf, heroMeta, resume, onDismissResume, items, settings, onSettings, done, practices, progressReady, progressFailed, saving, mark, pass, calm } = props
  const [sheet, setSheet] = useState(false)
  const [achievement, setAchievement] = useState<Achievement | null>(null)
  // Chapters seen so far keep their questions mounted, so answers survive paging; the question code loads when a chapter is first shown.
  const [visited, setVisited] = useState<readonly number[]>([])
  if (!visited.includes(index)) setVisited([...visited, index])
  const [busy, setBusy] = useState(false)
  const skip = useRef<(() => void) | null>(null)
  const stepper = useRef<HTMLDivElement>(null)
  const shown = chapters.length > 0
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  // The chapter on screen now, for a save that finishes after the reader has already paged elsewhere.
  const here = useRef(index)
  useEffect(() => { here.current = index }, [index])
  // One save at a time, decided before the next render: a second press in the same tick must not mark twice.
  const inflight = useRef(false)
  // The notice is for a lesson opened at its first page: any move on from there answers it.
  useEffect(() => { if (resume && index !== 0) onDismissResume() }, [resume, index, onDismissResume])

  // Anchors scroll to just under the sticky stepper: publish its height (it grows when the resume notice shows).
  useLayoutEffect(() => {
    const node = stepper.current
    const page = node?.closest<HTMLElement>('.study-page')
    if (!node || !page) return
    const publish = () => page.style.setProperty('--step-h', `${node.offsetHeight + 12}px`)
    publish()
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(publish)
    watch?.observe(node)
    return () => { watch?.disconnect(); page.style.removeProperty('--step-h') }
  }, [shown])

  // The floating 질문하기 / 맨 위로 buttons would sit on the text: study.css keeps them away until the end of the chapter is on screen.
  const currentEl = chapters[index]?.el
  useEffect(() => {
    const page = stepper.current?.closest<HTMLElement>('.study-page')
    const end = currentEl?.querySelector('.step-end')
    if (!page || !end || typeof IntersectionObserver === 'undefined') return
    page.setAttribute('data-lesson', '')
    const watch = new IntersectionObserver(([entry]) => page.toggleAttribute('data-at-end', !!entry && (entry.isIntersecting || entry.boundingClientRect.bottom < 0)))
    watch.observe(end)
    return () => { watch.disconnect(); page.removeAttribute('data-lesson'); page.removeAttribute('data-at-end') }
  }, [currentEl])

  // The achievement is skippable: Escape or a click anywhere. Enter and Space are left alone, so they still work on
  // whatever has focus while the notice is up.
  useEffect(() => {
    if (!achievement) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); skip.current?.() } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [achievement])

  const total = chapters.length
  const doneCount = chapters.filter((chapter) => done.has(chapter.id)).length

  const advance = useCallback(async (i: number, markIt: boolean) => {
    const chapter = chapters[i]
    if (!chapter || busy || inflight.current) return
    inflight.current = true
    setBusy(true)
    try {
      if (markIt && !done.has(chapter.id)) {
        if (!(await mark(chapter.id, true))) return
        if (!alive.current) return
        setAchievement({ chapter, position: i + 1, count: doneCount + 1, total, last: i === total - 1 })
        await new Promise<void>((resolve) => {
          const timer = window.setTimeout(resolve, calm ? ACHIEVE_CALM_MS : ACHIEVE_MS)
          skip.current = () => { window.clearTimeout(timer); resolve() }
        })
        skip.current = null
        if (!alive.current) return
        setAchievement(null)
      }
      // The reader paged away by key, swipe or stepper while this was saving: leave them where they went.
      if (here.current !== i) return
      if (i < total - 1) go(i + 1, { user: true })
      else requestAnimationFrame(() => { const panel = document.getElementById('step-complete'); panel?.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior }); panel?.focus({ preventScroll: true }) })
    } finally {
      inflight.current = false
      if (alive.current) setBusy(false)
    }
  }, [busy, calm, chapters, done, doneCount, go, mark, total])

  const undo = useCallback(async (chapterId: string) => {
    setBusy(true)
    try { await mark(chapterId, false) } finally { if (alive.current) setBusy(false) }
  }, [mark])

  const current = chapters[index]
  if (!chapters.length || !current) return null

  return <>
    <div ref={stepper} className="study-stepper">
      <div className="step-bar">
        <div className="step-title">
          <strong>{title}</strong>
          <small aria-live="off">{index + 1}장 / {total}장</small>
        </div>
        <nav className="step-nav" aria-label="장 이동"><Segments chapters={chapters} index={index} done={done} onPick={(i) => go(i, { user: true })} /></nav>
        <button type="button" className="step-toc" onClick={() => setSheet(true)} aria-haspopup="dialog"><ListTree size={16} aria-hidden="true" />목차</button>
      </div>
      {resume && (
        <div className="step-resume" role="region" aria-label="이어서 읽기">
          <span>지난번에 읽던 <b>{resume.title}</b></span>
          <button type="button" className="apple-action-secondary" onClick={() => { go(chapters.indexOf(resume), { user: true }); onDismissResume() }}>이어서 읽기</button>
          <button type="button" className="reader-icon" aria-label="이어서 읽기 안내 닫기" onClick={onDismissResume}><X size={16} aria-hidden="true" /></button>
        </div>
      )}
    </div>
    <CourseMeta courseId={courseId} total={total} host={heroMeta} />
    <ChapterOutline chapter={current} onGo={(id) => go(index, { user: true, anchor: id })} />
    <ReaderControls open={sheet} onClose={() => setSheet(false)} items={items} current={current.id} done={done} settings={settings} onSettings={onSettings}
      onGo={(id) => { const at = chapterOf(`#${id}`); if (at >= 0) go(at, { user: true, anchor: id === chapters[at].id ? undefined : id }) }} />
    <p className="step-live" role="status" aria-live="polite">{achievement ? `${achievement.position}장 완료. 진도 ${achievement.count} / ${achievement.total}${achievement.last ? '. 과정을 마쳤어요.' : ''}` : ''}</p>
    {achievement && (
      <div className="step-achieve" aria-hidden="true" onClick={() => skip.current?.()}>
        <div className="step-achieve-card" data-calm={calm || undefined}>
          <span className="step-achieve-check"><Check size={30} strokeWidth={3} /></span>
          <strong>{achievement.position}장 완료 · 진도 {achievement.count} / {achievement.total}</strong>
          <Segments chapters={chapters} index={index} done={new Set([...done, achievement.chapter.id])} fresh={achievement.chapter.id} />
          <small>{achievement.last ? '마지막 장이에요' : '다음 장으로 넘어갈게요'} · 건너뛰려면 누르세요</small>
        </div>
      </div>
    )}
    {chapters.map((chapter, i) => {
      const isDone = done.has(chapter.id)
      const last = i === total - 1
      const questionHost = visited.includes(i) && hasCoursePractice(courseId) ? createPortal(
        <Suspense fallback={null}><ChapterQuestions courseId={courseId} chapterId={chapter.id} completedIds={practices} onPass={pass} /></Suspense>, chapter.slots.quiz) : null
      const canMark = progressReady && !saving
      return <div key={chapter.id} style={{ display: 'contents' }}>
        <Opener chapter={chapter} />
        {questionHost}
        {createPortal(
          <div className="step-finish" data-done={isDone || undefined}>
            {last && isDone && <Suspense fallback={null}><CourseComplete courseId={courseId} chapters={chapters} done={done} onJump={(at) => go(at, { user: true })} /></Suspense>}
            <div className="step-actions">
              {isDone && <p className="step-done-note"><Check size={18} aria-hidden="true" />이 장은 완료했어요<button type="button" className="step-undo" disabled={busy || !canMark} onClick={() => void undo(chapter.id)}><Undo2 size={14} aria-hidden="true" />완료 취소</button></p>}
              {!isDone && !progressReady && <p className="step-note">{progressFailed ? '계정 진도를 불러오지 못해 완료 표시는 잠시 쉬어요. 읽기는 그대로 할 수 있어요.' : '진도를 불러오는 중이에요.'}</p>}
              <div className="step-buttons">
                {i > 0 && <button type="button" className="step-prev" onClick={() => go(i - 1, { user: true })}><ArrowLeft size={16} aria-hidden="true" />이전 장</button>}
                {isDone || !progressReady
                  ? !last && <button type="button" className="step-primary" onClick={() => go(i + 1, { user: true })}>다음 장<ArrowRight size={16} aria-hidden="true" /></button>
                  : <button type="button" className="step-primary" disabled={busy || !canMark} onClick={() => void advance(i, true)}>{last ? '과정 마치기' : '다 읽었어요 · 다음 장'}{!last && <ArrowRight size={16} aria-hidden="true" />}</button>}
                {!isDone && progressReady && !last && <button type="button" className="step-skip" onClick={() => go(i + 1, { user: true })}>아직이에요, 다음 장만 보기</button>}
              </div>
            </div>
          </div>, chapter.slots.actions)}
      </div>
    })}
  </>
}
