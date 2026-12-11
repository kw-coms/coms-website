// What a Unit (course) and a Path (roadmap track) contain, and the arithmetic of progress and ratings. No React here, so it is unit-tested.
import type { CtfCategory, CtfSummary } from '../../services/ctfApi'
import { courseQuestions } from './practice/bank'
import { isSqlCourse, SQL_EXERCISES_BY_COURSE } from './practice/sqlBank'
import { problemIndex } from './exercises/problemIndex'
import { exercisePath } from './exercises/problemNumbers'
import { findStudy } from './studies'
import { studyOutline } from './studyOutline'
import { PATH_LIST, UNITS } from './units'

/** CTF categories whose study guide (ctfLabels.ts) points at each course. Mirrors CTF_CATEGORY_GUIDES.lesson. */
export const UNIT_CTF_CATEGORIES: Record<string, CtfCategory[]> = {
  'web-hacking': ['WEB'], 'app-hacking': ['APP'], reversing: ['REVERSING'], security: ['CRYPTO', 'NETWORK'],
  forensics: ['FORENSICS', 'STEGO'], 'log-analysis': ['LOGS'], misc: ['MISC'],
}

export const unitIds = PATH_LIST.flatMap((path) => path.courses)
export const lectureCount = (id: string) => studyOutline[id]?.length ?? 0
/** The choice and query exercises of a course, each with the chapter it follows. */
export const quizItems = (id: string): { id: string; chapter: string }[] => {
  if (id === 'sql') return SQL_EXERCISES_BY_COURSE.sql
  const choices = courseQuestions[id] ?? []
  if (!isSqlCourse(id)) return choices
  const exercises = [...SQL_EXERCISES_BY_COURSE[id], ...choices]
  return studyOutline[id].flatMap(({ id: chapter }) => exercises.filter((exercise) => exercise.chapter === chapter))
}
export const quizCount = (id: string) => quizItems(id).length
export const algorithmProblems = (id: string) => [...new Map(problemIndex.filter((p) => p.study === id).map((p) => [p.id, p])).values()]
export const ctfFor = (id: string, all: CtfSummary[] | null | undefined) => (all ?? []).filter((c) => UNIT_CTF_CATEGORIES[id]?.includes(c.category))
export const hasLinkedCtf = (id: string) => Boolean(UNIT_CTF_CATEGORIES[id])

export interface UnitCounts { lectures: number; quizzes: number; problems: number }
/** `ctf` is the number of linked CTF challenges (0 until the catalogue is loaded). */
export const unitCounts = (id: string, ctf = 0): UnitCounts => ({ lectures: lectureCount(id), quizzes: quizCount(id), problems: algorithmProblems(id).length + ctf })

export interface CourseDone { chapters: readonly string[]; practices: readonly string[] }
/** Done lectures and quizzes of a course, counting only what the course still offers (a retired id in the reply is ignored). */
export function doneCounts(id: string, done: CourseDone | null | undefined) {
  const chapters = new Set(studyOutline[id]?.map((c) => c.id))
  const quizzes = new Set(quizItems(id).map((q) => q.id))
  return {
    lectures: done ? [...new Set(done.chapters)].filter((c) => chapters.has(c)).length : 0,
    quizzes: done ? [...new Set(done.practices)].filter((q) => quizzes.has(q)).length : 0,
  }
}
/** Progress of a unit: lectures and quizzes together. Algorithm and CTF problems are shown beside it, not inside it (a 24-challenge category would keep a lesson from ever finishing). 99 until everything is done. */
export function unitPercent(id: string, done: CourseDone | null | undefined) {
  const total = lectureCount(id) + quizCount(id)
  const d = doneCounts(id, done)
  const count = d.lectures + d.quizzes
  return total ? (count >= total ? 100 : Math.min(99, Math.round((count / total) * 100))) : 0
}
export const isUnitStarted = (id: string, done: CourseDone | null | undefined) => { const d = doneCounts(id, done); return d.lectures + d.quizzes > 0 }

export interface NextItem { kind: 'lecture' | 'quiz'; title: string; to: string }
/** The next thing to do: the first lecture not done, then the first chapter of quiz questions not done. Null once both are finished. */
export function nextItem(id: string, done: CourseDone | null | undefined): NextItem | null {
  const chapters = studyOutline[id] ?? []
  const lecture = chapters.find((c) => !done?.chapters.includes(c.id))
  if (lecture) return { kind: 'lecture', title: lecture.title, to: `/study/${id}#${lecture.id}` }
  const question = quizItems(id).find((q) => !done?.practices.includes(q.id))
  if (question) return { kind: 'quiz', title: `${chapters.find((c) => c.id === question.chapter)?.title ?? '퀴즈'} 퀴즈`, to: `/study/${id}/practice` }
  return null
}

export const formatMinutes = (minutes: number) => {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return h && m ? `약 ${h}시간 ${m}분` : h ? `약 ${h}시간` : `약 ${m}분`
}

export interface Rated { average: number | null; count: number }
/** Average of several rated units, weighted by how many members rated each. Null while nobody rated. */
export function weightedRating(units: Rated[]): Rated {
  const rated = units.filter((u) => u.average !== null && u.count > 0)
  const count = rated.reduce((sum, u) => sum + u.count, 0)
  if (!count) return { average: null, count: 0 }
  return { average: Math.round((rated.reduce((sum, u) => sum + (u.average as number) * u.count, 0) / count) * 10) / 10, count }
}

export interface PathSummary { lectures: number; quizzes: number; problems: number; minutes: number }
/** Problems are counted once per path: the shared core problems are offered by C, Java and Python alike. */
export function pathTotals(courses: string[], ctf: CtfSummary[] | null | undefined): PathSummary {
  const problems = new Set<string>()
  const sum = courses.reduce((acc, id) => {
    algorithmProblems(id).forEach((p) => problems.add(p.id))
    ctfFor(id, ctf).forEach((c) => problems.add(`ctf:${c.id}`))
    return { lectures: acc.lectures + lectureCount(id), quizzes: acc.quizzes + quizCount(id), minutes: acc.minutes + (UNITS[id]?.minutes ?? 0) }
  }, { lectures: 0, quizzes: 0, minutes: 0 })
  return { ...sum, problems: problems.size }
}

export const unitTitle = (id: string) => findStudy(id)?.title ?? id
export const algorithmLink = (studyId: string, id: string) => exercisePath(studyId, id)
export const ctfLink = (c: CtfSummary) => `/study/ctf/${c.number ?? c.id}`
