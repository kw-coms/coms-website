import { lazy, Suspense } from 'react'
import { Link } from 'react-router-dom'
import PageHeading from '../../../components/PageHeading'
import MembersGate, { AuthCheckFailed } from '../../../components/MembersGate'
import { useAuth } from '../../../contexts/useAuth'
import '../study.css'

const CertificationPractice = lazy(() => import('./CertificationPractice').then((module) => ({ default: module.CertificationPractice })))

export default function CertificationPracticePage() {
  const { user, loading, authError } = useAuth()
  return <div className="study-page"><div className="study-practice-shell">
    <Link to="/study">← 스터디 목록</Link>
    <PageHeading>자격증 실습</PageHeading>
    {loading ? <p role="status">회원 상태를 확인하는 중…</p>
      : user ? <Suspense fallback={<p role="status">실습을 불러오는 중…</p>}><CertificationPractice key={user.studentId} /></Suspense>
        : authError ? <AuthCheckFailed /> : <MembersGate title="자격증 실습은 동아리원만 할 수 있어요">로그인하면 SQLD와 정보처리기사 개념을 연습할 수 있어요.</MembersGate>}
  </div></div>
}
