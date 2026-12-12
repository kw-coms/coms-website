import { exercisesFor } from './problems'
import { selectInlineProblems } from './selection'
import { readProgress } from './progress'
import { chapterOf, problemStatus } from './navigation'
import { exercisePath, numberedProblemNumber } from './problemNumbers'
import { labMissions } from './labMissions'
import { ctfLinkFor } from './ctfLink'
import { hasCoursePractice } from '../practice/coursePracticeIds'
import { chapterProblemsFor } from '../chapterProblems'

function problemKey(id: string): string {
  const number = numberedProblemNumber(id)
  return number === undefined ? `e:${id}` : `n:${number}`
}

/** Append owned DOM only: the trusted lesson HTML and its demos stay untouched. A chapter's card goes into its `.step-slot-problems` when the step reader made one, and shows at most `limit` problems. */
export function initExerciseLinks(root: HTMLElement, studyId: string, navigate: (path: string) => void, limit = 4) {
  const problems = exercisesFor(studyId)
  const owned: HTMLElement[] = []
  const listeners: (() => void)[] = []
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => {
    const node = document.createElement(tag)
    if (className) node.className = className
    if (text) node.textContent = text
    return node
  }
  const link = (href: string, className: string, label: string) => {
    const a = el('a', className)
    a.href = href
    if (label) a.setAttribute('aria-label', label)
    const click = (event: MouseEvent) => {
      if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      event.preventDefault()
      navigate(href)
    }
    a.addEventListener('click', click)
    listeners.push(() => a.removeEventListener('click', click))
    return a
  }
  const progress = readProgress()
  const header = root.querySelector('.hero')
  let disposed = false
  const addCta = (href: string, title: string, noun: string, hint = '') => {
    if (!header || disposed) return
    const a = link(href, 'ex-cta', `${title}, ${noun}${hint}`)
    a.append(el('strong', undefined, title), el('span', 'ex-cta-sub', noun + hint), el('span', 'ex-arrow', '→'))
    a.lastElementChild?.setAttribute('aria-hidden', 'true')
    header.append(a)
    owned.push(a)
  }
  if (header) {
    const solved = problems.filter((p) => progress[p.id]?.solved).length
    const hint = solved ? ` · ${solved}개 해결` : ''
    const ctf = ctfLinkFor(studyId)
    if (problems.length) addCta(`/study/${studyId}/practice`, '직접 풀고 자동 채점받기', `실습 문제 ${problems.length}개`, hint)
    else if (studyId === 'arduino') addCta(`/study/${studyId}/practice`, '직접 풀고 자동 채점받기', `실습 미션 ${labMissions.length}개`)
    else if (hasCoursePractice(studyId)) {
      // The question banks are large: load them only for the count.
      void Promise.all([import('../practice/bank'), import('../practice/sqlBank')]).then(([{ courseQuestions }, { isSqlCourse, SQL_EXERCISES_BY_COURSE }]) => {
        const count = (courseQuestions[studyId]?.length ?? 0) + (isSqlCourse(studyId) ? SQL_EXERCISES_BY_COURSE[studyId].length : 0)
        if (count) addCta(`/study/${studyId}/practice`, '직접 풀고 자동 채점받기', `실습 문제 ${count}개`)
      }).catch(() => { /* chunk failed to load: the lesson simply has no practice button */ })
    } else if (ctf) addCta(ctf.to, 'CTF 문제 풀기', `CTF 문제실 · ${ctf.label}`)
  }
  for (const section of root.querySelectorAll<HTMLElement>('section[id]')) {
    const matches = problems.filter((p) => chapterOf(p, studyId) === section.id)
    if (!matches.length) continue
    const slot = section.querySelector('.step-slot-problems')
    // The curated cards are mounted by the step reader alongside this slot.
    const curated = slot ? chapterProblemsFor(studyId, section.id) : []
    // Compare by problem identity, not by href: curated cards build paths from the base course (web) and this
    // list from the lesson id (web-intermediate), so the same problem can have two different hrefs.
    const recommended = new Set(curated.flatMap(({ kind, id }) => (kind === 'algorithm' ? [`n:${Number(id)}`] : kind === 'exercise' ? [problemKey(id)] : [])))
    const remaining = matches.filter((problem) => !recommended.has(problemKey(problem.id)))
    if (!remaining.length) continue
    // With curated cards this list is the "더 풀어 보기" part of their section (an h4 under its h3), not a second block.
    const card = el(curated.length ? 'div' : 'aside', 'ex-inline')
    const head = el('div', 'ex-inline-head')
    head.append(curated.length ? el('h4', undefined, '더 풀어 보기') : el('h3', undefined, '이 장의 실습 문제'))
    if (matches.length > limit) {
      const more = link(`/study/${studyId}/practice?chapter=${encodeURIComponent(section.id)}`, 'ex-inline-more', `이 장 문제 전체 ${matches.length}개 보기`)
      more.textContent = `전체 ${matches.length}개 →`
      head.append(more)
    } else head.append(el('span', 'ex-inline-count', `${remaining.length}문제`))
    card.append(head)
    const list = el('ul', 'ex-inline-list')
    for (const p of selectInlineProblems(remaining, progress, limit)) {
      const status = problemStatus(progress[p.id])
      const number = numberedProblemNumber(p.id)
      const title = number === undefined ? p.title : `${number}번 · ${p.title}`
      const row = link(exercisePath(studyId, p.id), 'ex-inline-row', `${title}, 난이도 ${p.level} / 5, ${status}`)
      const dots = el('span', 'ex-dots', '●'.repeat(p.level) + '○'.repeat(5 - p.level))
      dots.setAttribute('aria-hidden', 'true')
      const badge = el('span', 'ex-badge', status)
      badge.setAttribute('aria-hidden', 'true')
      if (progress[p.id]?.solved) badge.dataset.state = 'solved'
      row.append(el('strong', undefined, title), dots, badge)
      const li = el('li')
      li.append(row)
      list.append(li)
    }
    card.append(list)
    ;(section.querySelector('.chapter-problems-more') ?? slot ?? section).append(card)
    owned.push(card)
  }
  return () => { disposed = true; listeners.forEach((remove) => remove()); owned.forEach((node) => node.remove()) }
}
