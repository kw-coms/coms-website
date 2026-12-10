import { Link } from 'react-router-dom'
import type { GroupCard } from '../../../services/studyGroupApi'
import { memberLabel } from '../../../utils/memberProfile'
import { statusLabel } from './studyGroupHelpers'
import './studyGroups.css'

export function GroupCards({ groups }: { groups: GroupCard[] }) {
  return <div className="study-groups-grid">{groups.map(group => <Link className="study-group-card" to={`${group.kind === 'CLUB' ? '/groups' : '/study/groups'}/${group.id}`} key={group.id}>
    <span className="study-group-state">{statusLabel(group.status)}{group.unreadCount ? ` · 새 메시지 ${group.unreadCount > 99 ? '99+' : group.unreadCount}` : ''}</span>
    <strong>{group.name}</strong>
    <span>{group.topicTags.join(' · ') || '주제 미정'}</span>
    <span>{group.schedule || '일정 협의 중'} · {memberLabel(group.leaderName ?? '', group.leaderGeneration)}</span>
    {group.interestCount != null && <span>관심 {group.interestCount}명</span>}
  </Link>)}</div>
}
