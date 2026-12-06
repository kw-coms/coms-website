import { lazy, Suspense } from 'react'
import { Link } from 'react-router-dom'
import { useParams } from 'react-router-dom'
import PageHeading from '../../../components/PageHeading'
import MembersGate, { AuthCheckFailed } from '../../../components/MembersGate'
import { useAuth } from '../../../contexts/useAuth'
import '../study.css'

const CertificationPractice = lazy(() => import('./CertificationPractice').then((module) => ({ default: module.CertificationPractice })))

export default function CertificationPracticePage() {
  const { track } = useParams()
  const { user, loading, authError } = useAuth()
  return <div className="study-page"><div className="study-practice-shell">
    <Link to="/study">← 스터디 목록</Link>
    <PageHeading>자격증 스터디</PageHeading>
    {loading ? <p role="status">회원 상태를 확인하는 중…</p>
      : user ? <Suspense fallback={<p role="status">자료를 불러오는 중…</p>}><CertificationPractice key={`${user.studentId}:${track ?? ''}`} trackId={track} /></Suspense>
        : authError ? <AuthCheckFailed /> : <MembersGate title="자격증 자료는 동아리원만 볼 수 있어요">로그인하면 자격증별 학습 자료와 필기·실무 연습을 볼 수 있어요.</MembersGate>}
  </div></div>
}
