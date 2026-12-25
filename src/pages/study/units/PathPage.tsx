import PageHeading from '../../../components/PageHeading'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, BarChart3, BookOpen, Check, CheckCircle2, Clock, Flag, ListChecks } from 'lucide-react'
import NotFoundPage from '../../../components/NotFoundPage'
import { findStudy } from '../studies'
import { TIER_LABELS, UNITS, findPath } from '../units'
import { formatMinutes, isUnitStarted, nextItem, pathTotals, unitPercent } from '../unitModel'
import { RatingText, TierChip } from './parts'
import { useAllProgress, useCtf, useUnitRatings, useViewer } from './useLearning'
import '../study.css'
import './unit.css'
import { useDocumentTitle } from '../../../hooks/useDocumentTitle'

const DIFFICULTY = ['매우 쉬운 난이도', '쉬운 난이도', '보통 난이도', '어려운 난이도', '매우 어려운 난이도']

function PathBody({ id }: { id: string }) {
  const path = findPath(id)!
  const { memberId } = useViewer()
  const { query, byCourse } = useAllProgress()
  useDocumentTitle(path.title)
  const waiting = Boolean(memberId) && query.isPending
  const ctf = useCtf()
  const ratings = useUnitRatings()
  const totals = pathTotals(path.courses, ctf.all)
  const stripRef = useRef<HTMLUListElement>(null)
  const [edge, setEdge] = useState({ start: true, end: true })
  const measure = useCallback(() => {
    const el = stripRef.current
    if (el) setEdge({ start: el.scrollLeft <= 4, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4 })
  }, [])
  useEffect(() => {
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [measure, path.courses.length])
  const slide = (dir: 1 | -1) => {
    const el = stripRef.current
    if (!el) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollBy({ left: dir * Math.max(280, el.clientWidth * 0.8), behavior: reduce ? 'auto' : 'smooth' })
  }
  return (
    <div role="main" className="study-hub unit-page unit-path-page">
      <div className="study-hub-inner">
        <nav className="unit-crumbs" aria-label="현재 위치"><Link to="/study"><ArrowLeft size={14} aria-hidden="true" /> 스터디 자료</Link></nav>
        <div className="path-grid">
          <header className="path-info">
            <PageHeading>{path.title} Path</PageHeading>
            <div className="path-meta"><TierChip tier={path.meta.tier} /><RatingText value={ratings.rated(path.courses)} /></div>
            <p className="unit-lead">{path.meta.summary}</p>
            <section className="unit-card path-detail">
              <h2>Path 상세</h2>
              <ul>
                <li><Clock size={16} aria-hidden="true" />총 {formatMinutes(totals.minutes)}</li>
                <li><BookOpen size={16} aria-hidden="true" />{totals.lectures}개의 강의</li>
                <li><Flag size={16} aria-hidden="true" />{totals.problems}개의 문제</li>
                <li><ListChecks size={16} aria-hidden="true" />{totals.quizzes}개의 퀴즈</li>
                <li><BarChart3 size={16} aria-hidden="true" />{TIER_LABELS[path.meta.tier]}, {DIFFICULTY[path.meta.tier]}</li>
              </ul>
              {ctf.failed && <p className="unit-note" role="alert">CTF 문제 정보를 불러오지 못해 문제 수가 빠져 있을 수 있어요. 새로고침해 주세요.</p>}
            </section>
          </header>
          <section className="path-units" aria-labelledby="path-units-title">
            <div className="path-units-head">
              <h2 id="path-units-title">{path.courses.length}개 Unit을 순서대로 학습해요</h2>
              {path.courses.length > 1 && <div className="path-arrows">
                <button type="button" className="ui-btn ui-btn--sm" aria-label="이전 Unit" disabled={edge.start} onClick={() => slide(-1)}><ArrowLeft size={16} aria-hidden="true" /></button>
                <button type="button" className="ui-btn ui-btn--sm" aria-label="다음 Unit" disabled={edge.end} onClick={() => slide(1)}><ArrowRight size={16} aria-hidden="true" /></button>
              </div>}
            </div>
            <ul className="path-strip" ref={stripRef} onScroll={measure}>
              {path.courses.map((unit, index) => {
                const study = findStudy(unit)!
                const meta = UNITS[unit]
                const done = memberId ? byCourse?.[unit] : null
                const finished = !waiting && unitPercent(unit, done) === 100
                const started = !waiting && isUnitStarted(unit, done)
                const label = waiting ? '불러오는 중…' : finished ? '복습하기' : started ? '이어서 학습하기' : '시작하기'
                const next = waiting ? null : nextItem(unit, done)
                return <li key={unit} className={finished ? 'path-card is-done' : 'path-card'} aria-label={`${index + 1}번째 Unit`}>
                  <div className="path-card-top">
                    <span className="path-card-label">{TIER_LABELS[meta.tier]} · {path.title}</span>
                    <h3><Link to={`/study/units/${unit}`}>{study.title}</Link></h3>
                    {finished && <span className="path-done"><CheckCircle2 size={14} aria-hidden="true" />완료</span>}
                  </div>
                  <p className="path-card-summary">{meta.summary}</p>
                  <ul className="unit-keywords unit-keywords--small">{meta.keywords.slice(0, 3).map((k) => <li key={k}>{k}</li>)}</ul>
                  {started && !finished && next && <p className="path-card-next"><Check size={13} aria-hidden="true" />다음: {next.title}</p>}
                  <Link className={finished || started ? 'ui-btn ui-btn--secondary ui-btn--block' : 'ui-btn ui-btn--primary ui-btn--block'} to={`/study/units/${unit}`}>{label}<span className="sr-only"> {study.title}</span></Link>
                </li>
              })}
            </ul>
          </section>
        </div>
      </div>
    </div>
  )
}

export default function PathPage() {
  const { id } = useParams()
  if (!findPath(id)) return <NotFoundPage />
  return <PathBody key={id} id={id!} />
}
