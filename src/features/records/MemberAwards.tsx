import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Trophy } from 'lucide-react'
import { useAuth } from '../../contexts/useAuth'
import { audienceOf, listMemberRecords, RECORD_CATEGORIES } from '../../services/clubRecordApi'
import { MedalIcon } from './RecordEmblem'

const categoryLabel = (value: string) => RECORD_CATEGORIES.find((item) => item.value === value)?.label ?? value

/** A member's approved awards, for their profile. Renders nothing while loading, on error, or when there are none. */
export default function MemberAwards({ profileId, className = '' }: { profileId: string; className?: string }) {
  const { user } = useAuth()
  const query = useQuery({
    queryKey: ['club-records', 'member', profileId, audienceOf(user)],
    queryFn: () => listMemberRecords(profileId),
    staleTime: 60_000,
    retry: false,
  })
  const records = query.data ?? []
  if (records.length === 0) return null
  return (
    <section className={`member-awards ${className}`} aria-label="수상 기록">
      <h3 className="member-awards-title"><Trophy size={15} aria-hidden="true" /> 수상 기록 <span>{records.length}</span></h3>
      <ul className="member-awards-list">
        {records.map((record) => (
          <li key={record.id}>
            <MedalIcon medal={record.medal} />
            <span className="member-awards-main">
              <strong>{record.title}</strong>
              <span>{record.award}{record.teamName ? ` · ${record.teamName}` : ''}</span>
            </span>
            <span className="member-awards-meta">{categoryLabel(record.category)} · {record.awardedOn.slice(0, 7).replace('-', '.')}</span>
          </li>
        ))}
      </ul>
      <Link to="/records" className="member-awards-more">전체 수상 기록</Link>
    </section>
  )
}
