import { BookOpen } from 'lucide-react'
import { Link } from 'react-router-dom'
import { relatedChaptersFor } from './chapterProblems'
import { findStudy } from './studies'
import './chapter-problems.css'

export default function RelatedChapters({ kind, id }: { kind: 'algorithm' | 'ctf'; id: string | number }) {
  const chapters = relatedChaptersFor(kind, id)
  if (chapters.length === 0) return null
  return <nav className="related-chapters" aria-label="관련 강의">
    <BookOpen size={16} aria-hidden="true" />
    <span>관련 강의</span>
    {chapters.map(({ courseId, chapterId, chapterNumber }) => <Link key={`${courseId}:${chapterId}`} to={`/study/${courseId}#${chapterId}`}>
      {findStudy(courseId)?.title ?? courseId} {chapterNumber}장
    </Link>)}
  </nav>
}
