import MemberLink from '../../../components/MemberLink'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getStudyGroupCourseProgress } from '../../../services/studyCourseProgressApi'
import { STUDIES } from '../studies'

export default function StudyGroupCourseProgress({ groupId, managerId }: { groupId: number; managerId: string }) {
  const [courseId, setCourseId] = useState('')
  const roster = useQuery({
    queryKey: ['study', groupId, 'course-progress', managerId, courseId],
    queryFn: () => getStudyGroupCourseProgress(groupId, courseId),
    enabled: Boolean(courseId && managerId),
  })
  return <section className="study-group-panel">
    <h2>과목별 학습 진도</h2>
    <p>승인된 참여자가 저장한 자기 학습 기록입니다. 강의 완료 체크와 연습 문제 완료 수를 확인할 수 있습니다.</p>
    <label>과목 <select value={courseId} onChange={(event) => setCourseId(event.target.value)}>
      <option value="">과목 선택</option>
      {STUDIES.map((study) => <option key={study.id} value={study.id}>{study.title}</option>)}
    </select></label>
    {courseId && roster.isPending && <p role="status">학습 진도를 불러오는 중…</p>}
    {roster.isError && <p role="alert">학습 진도를 불러오지 못했습니다. <button type="button" onClick={() => void roster.refetch()}>다시 시도</button></p>}
    {roster.isSuccess && (roster.data.length > 0 ? <ul aria-label="참여자 학습 진도">
      {roster.data.map((row) => <li className="study-group-rate" key={row.studentId}><span><MemberLink studentId={row.studentId} name={row.name} generation={row.generation} dense /></span><span>강의 {row.chaptersDone}개 · 실습 {row.practicesDone}개</span></li>)}
    </ul> : <p>승인된 참여자가 없습니다.</p>)}
  </section>
}
