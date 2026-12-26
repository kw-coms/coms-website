import { useQuery } from '@tanstack/react-query'
import ErrorState from '../../../components/common/ErrorState'
import { useAuth } from '../../../contexts/useAuth'
import { getStudyLog, listStudyMaterials, type GroupView } from '../../../services/studyGroupApi'
import { Linked, Materials } from './StudyRounds'
import { dayText, listOf, todayKst } from './roundHelpers'

/** What each past round did, newest first, for a full member who is not in the study. */
export default function StudyLog({ group }: { group: GroupView }) {
  const { user } = useAuth()
  const reader = Boolean(user) && user?.role !== 'ASSOCIATE'
  const query = useQuery({ queryKey: ['study', group.id, user?.studentId, 'log'], queryFn: () => getStudyLog(group.id), enabled: reader })
  const files = useQuery({ queryKey: ['study', group.id, user?.studentId, 'materials', 0], queryFn: () => listStudyMaterials(group.id), enabled: reader && Boolean(group.materialsOpen) })
  const thisYear = todayKst().slice(0, 4)
  const entries = listOf(query.data)
  // Closing the files again must also take away the titles this tab read while they were open.
  const opened = group.materialsOpen ? listOf(files.data) : []
  return <section className="study-group-panel" aria-labelledby="study-log-title">
    <h2 id="study-log-title">스터디 일지</h2>
    {!reader && <p className="study-quiet">정회원이 되면 회차마다 한 일을 볼 수 있어요.</p>}
    {reader && query.isPending && <p role="status">일지를 불러오는 중…</p>}
    {query.isError && <ErrorState title="일지를 불러오지 못했습니다." retryLabel="다시 불러오기" onRetry={() => void query.refetch()} />}
    {group.materialsOpen && files.isError && <ErrorState title="자료를 불러오지 못했습니다." retryLabel="다시 불러오기" onRetry={() => void files.refetch()} />}
    {query.isSuccess && entries.length === 0 && <p className="study-quiet">{group.status === 'ENDED' ? '남은 기록이 없어요.' : '아직 진행한 회차가 없어요. 모임을 하고 나면 여기에 기록이 쌓여요.'}</p>}
    {entries.length > 0 && <ol className="study-log">{entries.map(entry => <li key={entry.id}>
      <h3>{entry.roundNo}회 · {entry.topic}</h3>
      <p className="study-quiet">{[
        `${entry.date.startsWith(thisYear) ? '' : `${entry.date.slice(0, 4)}년 `}${dayText(entry.date)}`,
        entry.presentCount != null && `출석 ${entry.presentCount}명`,
        entry.materialCount > 0 && `자료 ${entry.materialCount}개`,
      ].filter(Boolean).join(' · ')}</p>
      {entry.log && <p className="study-group-description"><Linked text={entry.log} /></p>}
      <Materials group={group} items={opened.filter(item => item.studySessionId === entry.id)} />
    </li>)}</ol>}
  </section>
}
