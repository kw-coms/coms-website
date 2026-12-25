import { lazy, Suspense, useState } from 'react'
import { Link } from 'react-router-dom'
import PageHeading from '../../../components/PageHeading'
import MembersGate, { AuthCheckFailed } from '../../../components/MembersGate'
import { useAuth } from '../../../contexts/useAuth'
import { completeStudyPractice } from '../../../services/studyCourseProgressApi'
import { useCourseProgress, useSaveCourseProgress } from '../progress/useCourseProgress'
import { findStudy } from '../studies'
import { studyOutline } from '../studyOutline'
import { CourseChapterProblems } from '../ChapterProblemCards'
import { isSqlCourse } from './sqlBank'
import '../study.css'

const SqlPractice = lazy(() => import('./SqlPractice'))
const CoursePractice = lazy(() => import('./CoursePractice').then((module) => ({ default: module.CoursePractice })))

function MemberPractice({ id, studentId }: { id: string; studentId: string }) {
  const progress = useCourseProgress(studentId, id)
  const saveProgress = useSaveCourseProgress(studentId)
  const [failed, setFailed] = useState<string[]>([])

  async function savePass(exerciseId: string) {
    saveProgress(await completeStudyPractice(id, exerciseId))
  }

  async function recordPass(exerciseId: string) {
    try {
      await savePass(exerciseId)
      setFailed((previous) => previous.filter((item) => item !== exerciseId))
    } catch {
      setFailed((previous) => previous.includes(exerciseId) ? previous : [...previous, exerciseId])
    }
  }

  return <>
    {progress.isSuccess && <p className="study-practice-status">계정에 저장된 실습 {progress.data.practices.length}개</p>}
    {failed.length > 0 && <div className="study-practice-status" role="alert">
      실습 {failed.length}개의 완료 기록을 저장하지 못했습니다. <button type="button" className="apple-action-secondary" onClick={() => failed.forEach((exerciseId) => void recordPass(exerciseId))}>다시 저장</button>
    </div>}
    <Suspense fallback={<p role="status">실습을 불러오는 중…</p>}>
      {isSqlCourse(id) && <SqlPractice courseId={id} draftScope={studentId} completedIds={progress.data?.practices} onPass={savePass} />}
      {id !== 'sql' && <CoursePractice studyId={id} completedIds={progress.data?.practices} onPass={(exerciseId) => void recordPass(exerciseId)} />}
    </Suspense>
  </>
}

export default function CoursePracticePage({ id }: { id: string }) {
  const { user, loading, authError } = useAuth()
  const title = findStudy(id)?.title
  return <div role="main" className="study-page"><div className="study-practice-shell">
    <Link to={`/study/${id}`}>← {title} 강의</Link>
    <PageHeading>{title} 실습</PageHeading>
    <CourseChapterProblems courseId={id} chapters={studyOutline[id] ?? []} />
    {loading ? <p role="status">회원 상태를 확인하는 중…</p>
      : user ? <MemberPractice key={`${user.studentId}:${id}`} id={id} studentId={String(user.studentId)} />
        : authError ? <AuthCheckFailed /> : <MembersGate heading="h2" title="실습은 동아리원만 할 수 있어요">로그인하면 문제를 풀고 진도를 이어갈 수 있어요.</MembersGate>}
  </div></div>
}
