import { useParams } from 'react-router-dom'
import { useAuth } from '../../contexts/useAuth'
import StudyPage from './StudyPage'
import { CourseChapterProblems } from './ChapterProblemCards'
import { hasChapterProblems } from './chapterProblems'
import { studyOutline } from './studyOutline'

export default function ChapterProblemsStudyPage() {
  const { id = '' } = useParams()
  const { user, loading, authError } = useAuth()
  return <>
    <StudyPage />
    {!user && !loading && !authError && hasChapterProblems(id) && <div className="study-page chapter-problems-preview">
      <div className="mx-auto max-w-2xl px-4 pb-6">
        <CourseChapterProblems courseId={id} chapters={studyOutline[id] ?? []} preview />
      </div>
    </div>}
  </>
}
