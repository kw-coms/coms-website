import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../../../contexts/useAuth'
import { joinStudyGroup, type GroupCard } from '../../../services/studyGroupApi'
import { memberLabel } from '../../../utils/memberProfile'
import { GROUPS_KEY, statusLabel } from './studyGroupHelpers'
import { dayText } from './roundHelpers'

function Card({ group, mine }: { group: GroupCard; mine: boolean }) {
  const { user } = useAuth()
  const client = useQueryClient()
  const [applied, setApplied] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const status = group.myStatus ?? applied
  const full = group.capacity != null && group.memberCount != null && group.memberCount >= group.capacity
  const mode = group.joinMode ?? 'APPROVAL'
  const open = group.status === 'RECRUITING' || group.status === 'ACTIVE'
  const next = group.nextRound
  async function apply() {
    setBusy(true); setError('')
    try {
      const membership = await joinStudyGroup(group.id)
      setApplied(membership.status)
      void client.invalidateQueries({ queryKey: GROUPS_KEY })
    } catch (cause) { setError(cause instanceof Error ? cause.message : '신청하지 못했어요.') }
    finally { setBusy(false) }
  }
  return <article className="study-group-panel study-list-card">
    <span className="study-group-state">{status === 'PENDING' && group.status !== 'ENDED' ? '승인 대기' : statusLabel(group.status)}{group.unreadCount ? ` · 새 메시지 ${group.unreadCount > 99 ? '99+' : group.unreadCount}` : ''}</span>
    <h3><Link to={`/study/groups/${group.id}`}>{group.name}</Link></h3>
    {mine ? <>
      {next && <p className="study-list-when">{dayText(next.date)}{next.startTime ? ` ${next.startTime}` : ''}{next.place ? ` · ${next.place}` : ''}</p>}
      {next?.topic && <p>{next.topic}</p>}
      {!next && group.schedule && <p>{group.schedule}</p>}
      {Boolean(group.openHomeworkCount) && <p className="study-list-todo">안 한 과제 {group.openHomeworkCount}개</p>}
    </> : <>
      <p className="study-list-when">{group.schedule || '일정 협의 중'}</p>
      <p>{memberLabel(group.leaderName ?? '', group.leaderGeneration)}{group.capacity != null && group.memberCount != null ? ` · ${full ? '자리 마감' : `남은 자리 ${group.capacity - group.memberCount}`}` : ''}</p>
      {open && !status && group.removed && <p>리더가 내보내서 신청할 수 없어요. 리더에게 문의해 주세요.</p>}
      {open && !status && !group.removed && user && user.role !== 'ASSOCIATE' && (mode === 'INVITE' ? <p>초대로만 참여</p>
        : !full && <button type="button" className="apple-action-primary study-list-apply" disabled={busy} aria-label={`${group.name} ${mode === 'OPEN' ? '바로 참여' : '신청'}`} onClick={() => void apply()}>{mode === 'OPEN' ? '바로 참여' : '신청'}</button>)}
    </>}
    <span role="status" className="sr-only">{applied === 'PENDING' ? '신청했어요. 승인 대기' : applied === 'APPROVED' ? '참여했어요.' : ''}</span>
    {error && <p role="alert" className="ui-error">{error}</p>}
  </article>
}

const isMine = (group: GroupCard) => Boolean(group.myStatus) && group.status !== 'ENDED'

/** My studies, then what is recruiting, running and proposed; finished ones are folded away. */
export default function StudyList({ groups, tools }: { groups: GroupCard[]; tools?: ReactNode }) {
  const rest = groups.filter(group => !isMine(group))
  const sections: [string, GroupCard[]][] = [
    ['내 스터디', groups.filter(isMine)],
    ['모집 중', rest.filter(group => group.status === 'RECRUITING')],
    ['진행 중', rest.filter(group => group.status === 'ACTIVE')],
    ['제안', rest.filter(group => group.status === 'PROPOSED')],
  ]
  const ended = rest.filter(group => group.status === 'ENDED')
  const grid = (items: GroupCard[], mine = false) => <div className="study-groups-grid">{items.map(group => <Card key={group.id} group={group} mine={mine && group.myStatus !== 'PENDING'} />)}</div>
  return <>
    {sections.filter(([, items]) => items.length > 0).map(([title, items], index) => <section key={title} className="study-list-section" aria-label={title}>
      <div className="study-list-head"><h2>{title}</h2>{index === 0 && tools}</div>{grid(items, title === '내 스터디')}
    </section>)}
    {ended.length > 0 && <details className="study-list-section"><summary>끝난 스터디 {ended.length}개</summary>{grid(ended)}</details>}
  </>
}
