import PageHeading from '../../../components/PageHeading'
import { useMemo } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { ArrowLeft, BookOpen, Check, Clock, Flag, ListChecks, Code2 } from 'lucide-react'
import NotFoundPage from '../../../components/NotFoundPage'
import { useCourseProgress } from '../progress/useCourseProgress'
import { useProgress } from '../exercises/progress'
import { findStudy } from '../studies'
import { studyOutline } from '../studyOutline'
import { UNITS, pathOfUnit } from '../units'
import { CTF_CATEGORIES } from '../../ctf/ctfLabels'
import { algorithmLink, algorithmProblems, ctfFor, ctfLink, doneCounts, formatMinutes, hasLinkedCtf, nextItem, quizItems, unitCounts, unitPercent, UNIT_CTF_CATEGORIES } from '../unitModel'
import { Bar, ProgressRing, RatingText, TierChip } from './parts'
import RatingControl from './RatingControl'
import { useCtf, useRating, useViewer } from './useLearning'
import '../study.css'
import './unit.css'

const FOLD = 5

function State({ done, member }: { done: boolean; member: boolean }) {
  if (!member) return null
  return done ? <span className="unit-row-state unit-row-state--done"><Check size={14} aria-hidden="true" />완료</span> : <span className="unit-row-state">시작하기</span>
}

function Row({ to, icon, title, done, member, note }: { to: string; icon: React.ReactNode; title: string; done: boolean; member: boolean; note?: string }) {
  return <li><Link className="unit-row" to={to}>
    <span className="unit-row-icon" aria-hidden="true">{icon}</span>
    <span className="unit-row-title">{title}{note && <span className="unit-row-note"> · {note}</span>}</span>
    <State done={done} member={member} />
  </Link></li>
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="unit-block"><h2>{title}</h2>{children}</section>
}

function Goals({ heading, items }: { heading: string; items: string[] }) {
  return <div className="unit-goal"><h3>{heading}</h3><ul>{items.map((item) => <li key={item}><Check size={15} aria-hidden="true" /><span>{item}</span></li>)}</ul></div>
}

function UnitBody({ id }: { id: string }) {
  const study = findStudy(id)!
  const meta = UNITS[id]
  const path = pathOfUnit(id)
  const location = useLocation()
  const { user, loading, memberId } = useViewer()
  const member = Boolean(user)
  const progress = useCourseProgress(memberId, id)
  const done = member && progress.isSuccess ? progress.data : null
  const waiting = member && progress.isPending
  const showState = member && !waiting
  const solvedLocal = useProgress()
  const ctf = useCtf()
  const rating = useRating('UNIT', id, memberId)
  const linked = ctfFor(id, ctf.all)
  const algorithms = algorithmProblems(id)
  const counts = unitCounts(id, linked.length)
  const quizzes = quizItems(id)
  const d = doneCounts(id, done)
  const percent = unitPercent(id, done)
  const next = waiting ? null : nextItem(id, done)
  const lectureTotal = counts.lectures
  const algoDone = algorithms.filter((p) => solvedLocal[p.id]?.solved).length
  const ctfDone = linked.filter((c) => ctf.solved.has(c.id)).length
  const eligible = waiting ? null : lectureTotal > 0 && d.lectures * 100 >= lectureTotal * 50
  const outline = studyOutline[id]
  // One row per chapter of quiz questions, so a 30-question course does not make a 30-row list.
  const quizGroups = useMemo(() => outline.map((chapter) => ({ chapter, items: quizzes.filter((q) => q.chapter === chapter.id) })).filter((group) => group.items.length), [outline, quizzes])
  const problemRows = [
    ...algorithms.map((p) => ({ key: p.id, to: algorithmLink(id, p.id), title: p.title, done: Boolean(solvedLocal[p.id]?.solved), icon: <Code2 size={16} /> })),
    ...linked.map((c) => ({ key: c.id, to: ctfLink(c), title: c.title, done: ctf.solved.has(c.id), icon: <Flag size={16} /> })),
  ]
  const login = <Link className="ui-btn ui-btn--primary ui-btn--block" to="/login" state={{ from: location }}>로그인하고 학습하기</Link>
  const categories = UNIT_CTF_CATEGORIES[id] ?? []
  const inCategory = (category: string) => linked.filter((c) => c.category === category).length
  const solvedIn = (category: string) => linked.filter((c) => c.category === category && ctf.solved.has(c.id)).length
  return (
    <div role="main" className="study-hub unit-page">
      <div className="study-hub-inner">
        <nav className="unit-crumbs" aria-label="현재 위치">
          <Link to="/study"><ArrowLeft size={14} aria-hidden="true" /> 스터디 자료</Link>
          {path && <><span aria-hidden="true">/</span><Link to={`/study/paths/${path.id}`}>{path.title} Path</Link></>}
        </nav>
        <div className="unit-head"><PageHeading>{study.title}</PageHeading><p>{study.subtitle}</p></div>
        <div className="unit-grid">
          <aside className="unit-rail" aria-label="Unit 요약과 진행">
            <section className="unit-card">
              <div className="unit-card-top">
                <h2 className="unit-card-title">{study.title}</h2>
                <RatingText value={rating.data ?? { average: null, count: 0 }} />
                <TierChip tier={meta.tier} />
              </div>
              <div className="unit-card-detail">
                <h3>Unit 상세</h3>
                <ul>
                  <li><Clock size={16} aria-hidden="true" />{formatMinutes(meta.minutes)}</li>
                  <li><BookOpen size={16} aria-hidden="true" />{counts.lectures}개의 강의</li>
                  <li><Flag size={16} aria-hidden="true" />{counts.problems}개의 문제</li>
                  {counts.quizzes > 0 && <li><ListChecks size={16} aria-hidden="true" />{counts.quizzes}개의 퀴즈</li>}
                </ul>
                {counts.problems > 0 && <a className="unit-inline-link" href="#unit-practice">배운 개념으로 문제 풀어보기</a>}
              </div>
            </section>
            <section className="unit-card unit-card--progress">
              {waiting ? <p className="unit-progress-pct">불러오는 중…</p> : member ? <>
                <div className="unit-progress-head">
                  <ProgressRing percent={percent} label={`${study.title} 진도`} />
                  <div><p className="unit-progress-pct">{percent}% {percent === 100 ? '완료' : '진행중'}</p><p className="unit-progress-sub">강의와 퀴즈 {d.lectures + d.quizzes}/{counts.lectures + counts.quizzes}개 완료</p></div>
                </div>
                <Bar label="강의" done={d.lectures} total={counts.lectures} />
                {counts.quizzes > 0 && <Bar label="퀴즈" done={d.quizzes} total={counts.quizzes} />}
                {counts.problems > 0 && <Bar label="문제" done={algoDone + ctfDone} total={counts.problems} />}
                {next && <p className="unit-next"><span>다음</span>{next.title}</p>}
                {progress.isError && <p className="unit-note" role="alert">진도를 불러오지 못했어요. 새로고침해 주세요.</p>}
                <Link className="ui-btn ui-btn--primary ui-btn--block" to={next?.to ?? `/study/${id}`}>{percent === 100 ? '복습하기' : percent === 0 ? '학습 시작하기' : '이어서 학습하기'}</Link>
                <p className="unit-note">알고리즘·CTF 문제는 진도율에 포함되지 않아요.</p>
              </> : <>
                <p className="unit-progress-pct">{loading ? '불러오는 중…' : '로그인하면 진도가 기록돼요'}</p>
                <p className="unit-note">강의 본문과 문제는 동아리원이 볼 수 있어요.</p>
                {!loading && login}
              </>}
              {ctf.failed && <p className="unit-note" role="alert">CTF 문제 정보를 불러오지 못했어요. 새로고침해 주세요.</p>}
            </section>
            <section className="unit-card"><RatingControl kind="UNIT" id={id} memberId={memberId} eligible={eligible} lectures={{ done: d.lectures, total: lectureTotal }} summary={rating.data} /></section>
          </aside>
          <div className="unit-main">
            <Block title="Unit 설명"><p className="unit-lead">{meta.summary}</p></Block>
            <Block title="관련 키워드"><ul className="unit-keywords">{meta.keywords.map((keyword) => <li key={keyword}>{keyword}</li>)}</ul></Block>
            <Block title="학습목표">
              <Goals heading="이런 내용을 배워요" items={meta.outcomes} />
              <Goals heading="이런 분께 추천해요" items={meta.audience} />
              <Goals heading="이런 선수 지식이 필요해요" items={meta.prerequisites} />
            </Block>
            <Block title="구성">
              <div className="unit-list">
                <h3>강의 {counts.lectures}개</h3>
                <ol>{outline.map((chapter) => <Row key={chapter.id} to={`/study/${id}#${chapter.id}`} icon={<BookOpen size={16} />} title={chapter.title} done={Boolean(done?.chapters.includes(chapter.id))} member={showState} />)}</ol>
              </div>
              {quizGroups.length > 0 && <div className="unit-list">
                <h3>퀴즈 {counts.quizzes}개</h3>
                <ol>{quizGroups.map(({ chapter, items }) => {
                  const n = items.filter((q) => done?.practices.includes(q.id)).length
                  return <Row key={chapter.id} to={`/study/${id}/practice`} icon={<ListChecks size={16} />} title={chapter.title} note={showState ? `${n}/${items.length}문제` : `${items.length}문제`} done={n === items.length} member={showState} />
                })}</ol>
              </div>}
              {problemRows.length > 0 && <div className="unit-list">
                <h3>문제 {counts.problems}개</h3>
                <ol>{problemRows.slice(0, FOLD).map((row) => <Row key={row.key} to={row.to} icon={row.icon} title={row.title} done={row.done} member={showState} />)}</ol>
                {problemRows.length > FOLD && <details className="unit-more"><summary>나머지 {problemRows.length - FOLD}개 보기</summary><ol>{problemRows.slice(FOLD).map((row) => <Row key={row.key} to={row.to} icon={row.icon} title={row.title} done={row.done} member={showState} />)}</ol></details>}
              </div>}
            </Block>
            {counts.problems > 0 && <section className="unit-block" id="unit-practice" aria-labelledby="unit-practice-title">
              <h2 id="unit-practice-title">배운 개념으로 풀어보는 문제</h2>
              <div className="unit-practice">
                {algorithms.length > 0 && <Link className="unit-practice-card" to={`/study/${id}/practice`}><Code2 size={20} aria-hidden="true" /><span><b>알고리즘 연습 문제</b><span>{algorithms.length}문제{member ? ` · ${algoDone}문제 해결` : ''}</span></span></Link>}
                {hasLinkedCtf(id) && categories.map((category) => <Link key={category} className="unit-practice-card" to={`/study/ctf?category=${category}`}><Flag size={20} aria-hidden="true" /><span><b>CTF 문제 · {CTF_CATEGORIES[category]}</b><span>{inCategory(category) ? `${inCategory(category)}문제${showState ? ` · ${solvedIn(category)}문제 해결` : ''}` : 'CTF 문제실에서 풀어보세요'}</span></span></Link>)}
              </div>
            </section>}
          </div>
        </div>
      </div>
    </div>
  )
}

export default function UnitPage() {
  const { id } = useParams()
  if (!id || !findStudy(id) || !UNITS[id]) return <NotFoundPage />
  return <UnitBody key={id} id={id} />
}
