import { useQuery } from '@tanstack/react-query'
import ErrorState from '../../../components/common/ErrorState'
import MemberLink from '../../../components/MemberLink'
import { useAuth } from '../../../contexts/useAuth'
import { listStudyParticipants, type GroupView } from '../../../services/studyGroupApi'
import { listOf } from './roundHelpers'

const roleLabels = { LEADER: '스터디장', CO_LEADER: '공동 스터디장', MEMBER: '' }

/** Who took part, for a full member who is not in the study; the members have their own tab. */
export default function Participants({ group }: { group: GroupView }) {
  const { user } = useAuth()
  const reader = Boolean(user) && user?.role !== 'ASSOCIATE'
  const query = useQuery({ queryKey: ['study', group.id, user?.studentId, 'participants'], queryFn: () => listStudyParticipants(group.id), enabled: reader })
  const people = listOf(query.data)
  if (!reader) return null
  return <section className="study-group-panel" aria-labelledby="study-people-title">
    <h2 id="study-people-title">참여한 사람{people.length > 0 && ` · ${people.length}명`}</h2>
    {query.isPending && <p role="status">참여한 사람을 불러오는 중…</p>}
    {query.isError && <ErrorState title="참여한 사람을 불러오지 못했습니다." retryLabel="다시 불러오기" onRetry={() => void query.refetch()} />}
    {query.isSuccess && people.length === 0 && <p className="study-quiet">아직 참여한 사람이 없어요.</p>}
    {people.length > 0 && <ul className="study-people">{people.map((person, index) => <li key={person.profileId ?? index}>
      <MemberLink className="study-person" profileId={person.profileId} name={person.name} generation={person.generation} />
      {roleLabels[person.role] && <span className="study-quiet">{roleLabels[person.role]}</span>}
    </li>)}</ul>}
  </section>
}
