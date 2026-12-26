import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../../../contexts/useAuth'
import { joinStudyGroup, type GroupCard } from '../../../services/studyGroupApi'
import { memberLabel } from '../../../utils/memberProfile'
import { byTerm, GROUPS_KEY, levelLabels, NAMES_SHOWN, statusLabel, whoStyle } from './studyGroupHelpers'
import { dayText } from './roundHelpers'
import { GroupFace } from './GroupLook'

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
  const ended = group.status === 'ENDED'
  const Title = ended ? 'h4' : 'h3' // a finished study stands under the heading of its term
  const people = [memberLabel(group.leaderName ?? '', group.leaderGeneration), ...(group.coLeaders ?? []).map(person => `공동 ${memberLabel(person.name, person.generation)}`)].filter(Boolean).join(' · ')
  const seats = group.capacity != null && group.memberCount != null ? full ? '자리 마감' : `남은 자리 ${group.capacity - group.memberCount}` : ''
  const facts = [group.level && levelLabels[group.level], group.roundsDone ? `${group.roundsDone}회차 진행` : '', group.memberCount ? `멤버 ${group.memberCount}명` : '', !mine && open && seats].filter(Boolean).join(' · ')
  const own = group.myAttendance
  async function apply() {
    setBusy(true); setError('')
    try {
      const membership = await joinStudyGroup(group.id)
      setApplied(membership.status)
      void client.invalidateQueries({ queryKey: GROUPS_KEY })
    } catch (cause) { setError(cause instanceof Error ? cause.message : '신청하지 못했어요.') }
    finally { setBusy(false) }
  }
  return <article className="study-group-panel study-list-card study-face-card" style={whoStyle(group)}>
    <GroupFace group={group} />
    <div className="study-face-body">
    <span className="study-group-state">{status === 'PENDING' && group.status !== 'ENDED' ? '승인 대기' : statusLabel(group.status)}{group.unreadCount ? ` · 새 메시지 ${group.unreadCount > 99 ? '99+' : group.unreadCount}` : ''}</span>
    <Title><Link to={`/study/groups/${group.id}`}>{group.name}</Link></Title>
    {mine ? <>
      {next && <p className="study-list-when">{dayText(next.date)}{next.startTime ? ` ${next.startTime}` : ''}{next.place ? ` · ${next.place}` : ''}</p>}
      {next?.topic && <p>{next.topic}</p>}
      {!next && group.schedule && <p>{group.schedule}</p>}
    </> : !ended && <p className="study-list-when">{group.schedule || '일정 협의 중'}</p>}
    {people && <p>{people}</p>}
    {facts && <p>{facts}</p>}
    {own && (ended || own.eligible > 0) && <p className="study-list-own">{[ended && '참여했어요', own.eligible > 0 && `내 출석 ${own.attended}/${own.eligible}`].filter(Boolean).join(' · ')}</p>}
    {mine && Boolean(group.openHomeworkCount) && <p className="study-list-todo">안 한 과제 {group.openHomeworkCount}개</p>}
    {open && !status && group.removed && <p>리더가 내보내서 신청할 수 없어요. 리더에게 문의해 주세요.</p>}
    {open && !status && !group.removed && user && user.role !== 'ASSOCIATE' && (mode === 'INVITE' ? <p>초대로만 참여</p>
      : !full && <><button type="button" className="apple-action-primary study-list-apply" disabled={busy} aria-label={`${group.name} ${mode === 'OPEN' ? '바로 참여' : '신청'}`} onClick={() => void apply()}>{mode === 'OPEN' ? '바로 참여' : '신청'}</button><small>{NAMES_SHOWN}</small></>)}
    <span role="status" className="sr-only">{applied === 'PENDING' ? '신청했어요. 승인 대기' : applied === 'APPROVED' ? '참여했어요.' : ''}</span>
    {error && <p role="alert" className="ui-error">{error}</p>}
    </div>
  </article>
}

// Ended with nobody but its leader and no round held, such as a proposal taken back: there is nothing to look back on.
const neverRan = (group: GroupCard) => !group.myStatus && group.roundsDone === 0 && (group.memberCount ?? 2) <= 1
const isMine = (group: GroupCard) => Boolean(group.myStatus) && group.status !== 'ENDED'

/** My studies, then what is recruiting, running and proposed, and the finished ones by term. */
export default function StudyList({ groups, tools }: { groups: GroupCard[]; tools?: ReactNode }) {
  const rest = groups.filter(group => !isMine(group))
  const sections: [string, GroupCard[]][] = [
    ['내 스터디', groups.filter(isMine)],
    ['모집 중', rest.filter(group => group.status === 'RECRUITING')],
    ['진행 중', rest.filter(group => group.status === 'ACTIVE')],
    ['제안', rest.filter(group => group.status === 'PROPOSED')],
  ]
  const ended = rest.filter(group => group.status === 'ENDED' && !neverRan(group))
  const grid = (items: GroupCard[], mine = false) => <div className="study-groups-grid">{items.map(group => <Card key={group.id} group={group} mine={mine && group.myStatus !== 'PENDING'} />)}</div>
  return <>
    {sections.filter(([, items]) => items.length > 0).map(([title, items], index) => <section key={title} className="study-list-section" aria-label={title}>
      <div className="study-list-head"><h2>{title}</h2>{index === 0 && tools}</div>{grid(items, title === '내 스터디')}
    </section>)}
    {ended.length > 0 && <section className="study-list-section" aria-label="끝난 스터디">
      <div className="study-list-head"><h2>끝난 스터디</h2></div>
      {byTerm(ended).map(([term, items]) => <div key={term} className="study-list-term"><h3>{term}</h3>{grid(items)}</div>)}
    </section>}
  </>
}
