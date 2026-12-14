import catalog from './chapterProblemCatalog.json'
import type { ChapterProblemReference } from './chapterProblems'
import { exercisePath, numberedProblemPath } from './exercises/problemNumbers'

type PublicCard = { title: string; difficulty: string }
const publicCatalog: Readonly<Record<string, PublicCard>> = catalog
const judgeLanguages: Readonly<Record<string, string>> = { c: 'c', cpp: 'cpp', java: 'java', python: 'python', web: 'javascript' }

export function getChapterProblemDetails({ kind, id }: ChapterProblemReference, courseId: string): (PublicCard & { href: string }) | undefined {
  const metadata = publicCatalog[`${kind}:${id}`]
  if (!metadata) return undefined

  const baseCourse = courseId.split('-')[0]
  if (kind === 'algorithm') {
    return { ...metadata, href: numberedProblemPath(Number(id), judgeLanguages[baseCourse]) }
  }
  if (kind === 'exercise') {
    return { ...metadata, href: exercisePath(baseCourse, id) }
  }
  if (kind === 'sql') {
    return { ...metadata, href: `/study/${courseId}/practice?problem=${encodeURIComponent(id)}#sql-practice-title` }
  }
  return { ...metadata, href: `/study/ctf/${encodeURIComponent(id)}` }
}
