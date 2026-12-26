import { Fragment, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check } from 'lucide-react'
import MemberLink from '../../../components/MemberLink'
import { confirmDialog } from '../../../components/common/ConfirmDialog'
import { useAuth } from '../../../contexts/useAuth'
import { usePermissions } from '../../../contexts/usePermissions'
import { checkInToAttendance } from '../../../services/attendanceApi'
import {
  approveStudyGroup, decideStudyMember, downloadStudyRates, endStudyGroup, getStudyGroup, getStudyRates,
  joinStudyGroup, leaveStudyGroup, listStudyMembers, markStudyAttendance, removeStudyInterest, removeStudyMember,
  replaceStudyLeader, restoreStudyMember, rotateInviteCode, saveStudyInterest, setCoLeader, setMaterialsOpen, setStudyGroupHidden, startStudyGroup,
  updateStudyGroup, type GroupView, type GroupWrite, type Interest, type Membership, type RateRow, type RosterRow, type StudySession,
} from '../../../services/studyGroupApi'
import { presentCount, useAction, useRoster } from './groupHooks'
import IntroFields from './IntroFields'
import { GroupLook } from './GroupLook'
import { AddMember } from './AddMember'
import { attendancePercent, clearPrivateGroupQueries, interestBars, levelLabels, NAMES_SHOWN, statusLabel } from './studyGroupHelpers'
import { saveBlob, todayKst } from './roundHelpers'
import { memberLabel } from '../../../utils/memberProfile'

const weekdays = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'] as const
const weekdayLabels = ['월', '화', '수', '목', '금', '토', '일']
const bands = ['MORNING', 'AFTERNOON', 'EVENING', 'NIGHT'] as const
const bandLabels = ['오전', '오후', '저녁', '밤']
const slotLabel = (slot: string) => { const [day, band] = slot.split('_'); return `${weekdayLabels[weekdays.indexOf(day as typeof weekdays[number])] ?? day}요일 ${bandLabels[bands.indexOf(band as typeof bands[number])] ?? band}` }
const cardClass = 'study-group-panel'
const joinLabels = { OPEN: '바로 가입', APPROVAL: '리더 승인 후 가입', INVITE: '초대 링크로 가입' } as const


/** The condition line under a group's name: its state, topics and time. */
export function GroupLine({ group }: { group: GroupView }) {
  return <><span className="study-group-state">{group.hidden && '숨김 · '}{statusLabel(group.status)}</span> {group.topicTags.join(' · ')} · {group.schedule || '일정 협의 중'}</>
}

export function Button({ children, onClick, disabled, secondary = false }: { children: ReactNode; onClick: () => void; disabled?: boolean; secondary?: boolean }) {
  return <button type="button" className={secondary ? 'apple-action-secondary' : 'apple-action-primary'} onClick={onClick} disabled={disabled}>{children}</button>
}

function revealTab(button: HTMLButtonElement | null) {
  const list = button?.parentElement
  if (!button || !list) return
  const left = button.offsetLeft
  const right = left + button.offsetWidth
  if (left < list.scrollLeft) list.scrollLeft = left
  else if (right > list.scrollLeft + list.clientWidth) list.scrollLeft = right - list.clientWidth
}

export function GroupTabs<T extends string>({ idBase, tabs, active, label, suffix, onPick }: { idBase: string; tabs: T[]; active: T; label: string; suffix?: (tab: T) => string; onPick: (tab: T) => void }) {
  const activeIndex = tabs.indexOf(active)
  function handleTabKey(event: KeyboardEvent<HTMLDivElement>) {
    let next: number
    switch (event.key) {
      case 'ArrowRight': next = (activeIndex + 1) % tabs.length; break
      case 'ArrowLeft': next = (activeIndex + tabs.length - 1) % tabs.length; break
      case 'Home': next = 0; break
      case 'End': next = tabs.length - 1; break
      default: return
    }
    event.preventDefault()
    event.currentTarget.querySelectorAll('button')[next]?.focus({ preventScroll: true })
    onPick(tabs[next])
  }
  return <div className="study-group-tabs" role="tablist" aria-label={label} onKeyDown={handleTabKey}>
    {tabs.map((item, index) => <button key={item} id={`${idBase}-${index}`} type="button" role="tab"
      aria-controls={`${idBase}-panel`} aria-selected={item === active} tabIndex={item === active ? 0 : -1}
      ref={item === active ? revealTab : undefined} onClick={() => onPick(item)}>{item}{suffix?.(item)}</button>)}
  </div>
}

function InterestPanel({ group, refresh }: { group: GroupView; refresh: () => void }) {
  const [slots, setSlots] = useState<string[]>(group.myInterest?.slots ?? [])
  const [level, setLevel] = useState<Interest['level']>(group.myInterest?.level)
  const action = useAction(refresh)
  const canRespond = group.status === 'PROPOSED' || group.status === 'RECRUITING'
  const summary = group.interestSummary
  return <section className={cardClass}>
    <h2>수요조사 · 관심 {summary.total}명</h2>
    {canRespond && <>
      <div className="study-group-actions"><Button disabled={action.busy} onClick={() => void action.run(() => saveStudyInterest(group.id, { slots, level }))}>{group.myInterest ? '관심 정보 저장' : '관심 있어요'}</Button>
        {group.myInterest && <Button secondary disabled={action.busy} onClick={() => void action.run(() => removeStudyInterest(group.id))}>관심 취소</Button>}</div>
      <fieldset className="study-group-interest-slots">
        <legend>선호 시간 (여러 개 선택)</legend>
        <div aria-hidden="true"><span />{bandLabels.map(label => <span key={label}>{label}</span>)}</div>
        {weekdays.map((day, index) => <div key={day}>
          <b aria-hidden="true">{weekdayLabels[index]}</b>
          {bands.map(band => {
            const slot = `${day}_${band}`
            const selected = slots.includes(slot)
            return <button key={slot} type="button" aria-label={slotLabel(slot)} aria-pressed={selected}
              onClick={() => setSlots(current => selected ? current.filter(value => value !== slot) : [...current, slot])}>
              {selected && <Check size={18} aria-hidden="true" />}
            </button>
          })}
        </div>)}
      </fieldset>
      <label className="study-group-field">수준 <select value={level ?? ''} onChange={event => setLevel(event.target.value ? event.target.value as Interest['level'] : undefined)}><option value="">선택 안 함</option>{Object.entries(levelLabels).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></label>
    </>}
    {action.error && <p role="alert" className="ui-error">{action.error}</p>}
    <div className="study-group-bars"><h3>관심 수준</h3>{interestBars(summary.levels, summary.total).map(item => <div className="study-group-bar" key={item.key}><span>{levelLabels[item.key as keyof typeof levelLabels] ?? item.key}</span><div><i style={{ width: `${item.width}%` }} /></div><b>{item.count}</b></div>)}
      <h3>선호 시간</h3>{interestBars(summary.slots, summary.total).map(item => <div className="study-group-bar" key={item.key}><span>{slotLabel(item.key)}</span><div><i style={{ width: `${item.width}%` }} /></div><b>{item.count}</b></div>)}
    </div>
    {group.manager && summary.names && summary.names.length > 0 && <details><summary>관심 있는 회원 보기</summary><ul>{summary.names.map(person => <li key={person.profileId}><MemberLink profileId={person.profileId} name={person.name} generation={person.generation} dense /></li>)}</ul></details>}
  </section>
}

/** `log` is the study's record for a reader who is not in it; a member reads it in the rounds. */
export function IntroTab({ group, refresh, invite, log }: { group: GroupView; refresh: () => void; invite: string; log?: ReactNode }) {
  const club = group.kind === 'CLUB'
  const [code, setCode] = useState(invite)
  const { user } = useAuth()
  const action = useAction(refresh)
  const canJoin = user && user.role !== 'ASSOCIATE' && (group.status === 'RECRUITING' || group.status === 'ACTIVE') && !group.myMembership
  const mode = group.joinMode ?? 'APPROVAL'
  const facts: [string, ReactNode][] = [
    ['주제', group.topicTags.join(' · ') || '미정'],
    ['학기', group.term],
    ['일정', group.schedule || '협의 중'],
    ['장소', group.place || '협의 중'],
    [club ? '리더' : '스터디장', <MemberLink profileId={group.leaderProfileId} name={group.leaderName} generation={group.leaderGeneration} />],
    ['정원', group.capacity ?? '제한 없음'],
    ['정기 일정', group.scheduleDays?.length ? `매주 ${group.scheduleDays.map(day => weekdayLabels[weekdays.indexOf(day as typeof weekdays[number])]).join('·')}${group.startTime ? ` ${group.startTime}` : ''}` : '협의 중'],
    [club ? '수준' : '난이도', group.level ? levelLabels[group.level] : '제한 없음'],
    ['가입 방식', joinLabels[mode]],
    ...(group.audience ? [['추천 대상', group.audience] as [string, ReactNode]] : []),
    ...(group.preparation ? [['참여 준비', group.preparation] as [string, ReactNode]] : []),
    ...(group.coLeaders?.length ? [['공동 스터디장', group.coLeaders.map((person, index) => <Fragment key={person.profileId ?? index}>{index > 0 && ', '}<MemberLink profileId={person.profileId} name={person.name} generation={person.generation} /></Fragment>)] as [string, ReactNode]] : []),
    ...(group.onlineUrl ? [['온라인 주소', <a href={group.onlineUrl} target="_blank" rel="noopener noreferrer">{group.onlineUrl}</a>] as [string, ReactNode]] : []),
  ]
  const mainFacts = ['난이도', '추천 대상', '참여 준비', '일정', '장소', '스터디장', '공동 스터디장', '정원']
  const fact = ([label, value]: [string, ReactNode]) => <div key={label} className={label === '추천 대상' || label === '참여 준비' ? 'is-wide' : undefined}><dt>{label}</dt><dd>{value}</dd></div>
  return <div className="study-group-stack">
    <section className={cardClass}><h2>모임 소개</h2><p className="study-group-description">{group.description}</p>{club ? <dl className="study-group-details">{facts.map(fact)}</dl> : <><dl className="study-group-details study-intro">{mainFacts.flatMap(label => facts.filter(item => item[0] === label)).map(fact)}</dl>
      <details><summary>자세히</summary><dl className="study-group-details">{facts.filter(([label]) => !mainFacts.includes(label)).map(fact)}</dl></details></>}
      {canJoin && mode === 'INVITE' && invite && <p>초대 링크로 들어오셨습니다. 아래 버튼을 눌러야 참여가 됩니다.</p>}
      {canJoin && mode === 'INVITE' && <form className="study-group-inline" onSubmit={event => { event.preventDefault(); void action.run(() => joinStudyGroup(group.id, code.trim())) }}>
        <label>초대 코드 <input required value={code} onChange={event => setCode(event.target.value)} autoComplete="off" /></label>
        <button className="apple-action-primary" disabled={action.busy}>가입하기</button></form>}
      {canJoin && mode !== 'INVITE' && <Button disabled={action.busy} onClick={() => void action.run(() => joinStudyGroup(group.id))}>{mode === 'OPEN' ? '바로 참여' : '참여 신청'}</Button>}
      {canJoin && !club && <p className="study-quiet">{NAMES_SHOWN}</p>}
      {group.myMembership?.status === 'PENDING' && <p>참여 승인을 기다리는 중입니다.</p>}
      {group.myMembership?.status === 'REMOVED' && <p role="status">리더가 멤버에서 제거했습니다. 리더가 복원해야 다시 참여할 수 있습니다.</p>}
      {group.myMembership?.status === 'APPROVED' && <p>이 {club ? '소모임' : '스터디'}에 참여 중입니다.</p>}
      {action.error && <p role="alert" className="ui-error">{action.error}</p>}
    </section>
    {log}
    {!club && group.status !== 'ENDED' && <InterestPanel group={group} refresh={refresh} />}
    <div className="study-group-related"><Link to="/meet">모임 날짜 투표</Link><Link to="/gatherings">자유 모임</Link></div>
  </div>
}


export function CheckInForm({ group, sessionId, onDone }: { group: GroupView; sessionId: number; onDone: () => void }) {
  const [code, setCode] = useState('')
  const action = useAction(onDone)
  return <>
    <form className="study-group-checkin" onSubmit={event => { event.preventDefault(); void action.run(() => checkInToAttendance(code, { studyGroupId: group.id, studySessionId: sessionId })) }}><label>코드 입력 <input inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={code} onChange={event => setCode(event.target.value.replace(/\D/g, ''))} required aria-label="출석 코드" /></label><button className="apple-action-primary" disabled={action.busy}>출석하기</button></form>
    {action.error && <p role="alert" className="ui-error">{action.error}</p>}
  </>
}


export function Roster({ group, session, manage, attendance, heading = true }: { group: GroupView; session: StudySession; manage: boolean; attendance: ReturnType<typeof useRoster>; heading?: boolean }) {
  const { query, mark } = attendance
  const roster = query.data ?? []
  return <>
    {query.isPending && <p role="status">출석 명단을 불러오는 중…</p>}
    {query.isError && <p role="alert" className="ui-error">출석 명단을 불러오지 못했습니다.</p>}
    {query.isSuccess && <div className="study-group-roster">{heading && <h4>이번 출석 · {presentCount(roster)}명</h4>}{roster.map((row, index) => <div key={row.studentId ?? row.profileId ?? `row-${index}`} className="study-group-roster-row"><span><MemberLink profileId={row.profileId} name={row.name} generation={row.generation} dense /></span><span>{row.status === 'PRESENT' ? '출석' : row.status === 'LATE' ? '지각' : row.status === 'ABSENT' ? '결석' : '미기록'}{row.checkedAt ? ` · ${row.checkedAt.slice(11, 16)}` : ''}{row.source === 'MANUAL' && manage ? ' · 수동' : ''}</span>{manage && row.approvedMember && Boolean(row.studentId) && <select aria-label={`${row.name} 출석 상태`} value={row.status ?? ''} disabled={mark.busy} onChange={event => void mark.run(() => markStudyAttendance(group.id, session.id, row.studentId!, event.target.value as 'PRESENT' | 'ABSENT' | 'LATE'))}><option value="" disabled>미기록</option><option value="PRESENT">출석</option><option value="LATE">지각</option><option value="ABSENT">결석</option></select>}</div>)}</div>}
    {mark.error && <p role="alert" className="ui-error">{mark.error}</p>}
  </>
}

export function RatesList({ group, manage }: { group: GroupView; manage: boolean }) {
  const { user } = useAuth()
  const query = useQuery({ queryKey: ['study', group.id, user?.studentId, 'rates'], queryFn: () => getStudyRates(group.id), enabled: manage })
  const action = useAction(() => {})
  async function csv() { await action.run(async () => saveBlob(await downloadStudyRates(group.id), `study-${group.id}-attendance.csv`)) }
  return <><div className="study-group-split"><h2>멤버별 출석률</h2><Button secondary disabled={action.busy} onClick={() => void csv()}>CSV 다운로드</Button></div>{action.error && <p role="alert" className="ui-error">{action.error}</p>}{query.isPending && <p role="status">출석률을 불러오는 중…</p>}{query.isError && <p role="alert">출석률을 불러오지 못했습니다.</p>}{query.data?.map((row: RateRow) => <div className="study-group-rate" key={row.studentId}><span><MemberLink profileId={row.profileId} name={row.name} generation={row.generation} dense /></span><span>{row.attended}/{row.eligible}회 · {attendancePercent(row)}%</span></div>)}</>
}

export function MembersTab({ group, refresh }: { group: GroupView; refresh: () => void }) {
  const { user } = useAuth()
  const client = useQueryClient()
  const { can } = usePermissions()
  const query = useQuery({ queryKey: ['study', group.id, user?.studentId, 'members', group.manager], queryFn: () => listStudyMembers(group.id), enabled: Boolean(group.manager || group.myMembership?.status === 'APPROVED') })
  const action = useAction(() => { void query.refetch(); refresh() })
  const [leaderId, setLeaderId] = useState('')
  const officer = can('activity.write')
  // Who may appoint a co-leader or hand the study over; a 소모임 has neither.
  const owner = group.kind !== 'CLUB' && (officer || group.leader)
  const running = group.status !== 'ENDED'
  const others = query.data?.filter(member => member.status === 'APPROVED' && member.role !== 'LEADER') ?? []
  async function handOver(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = others.find(member => member.studentId === leaderId)?.name
    if (await confirmDialog({ message: `${name}님에게 스터디장을 넘길까요? 넘기면 다시 가져올 수 없어요.`, confirmText: '넘기기' })) await action.run(() => replaceStudyLeader(group.id, leaderId))
  }
  if (!group.manager && group.myMembership?.status !== 'APPROVED') return <section className={cardClass}>참여가 승인되면 멤버 목록을 볼 수 있습니다.</section>
  return <section className={cardClass}><h2>멤버</h2>{officer && group.status !== 'PROPOSED' && query.data && <AddMember group={group} members={query.data} refresh={() => { void query.refetch(); refresh() }} />}{query.isPending && <p role="status">멤버를 불러오는 중…</p>}{query.isError && <p role="alert" className="ui-error">멤버 목록을 불러오지 못했습니다.</p>}
    {query.data?.filter(member => group.manager || member.status === 'APPROVED').map((member: Membership, index) => <div className="study-group-member" key={member.studentId ?? member.profileId ?? `member-${index}`}><span><strong><MemberLink profileId={member.profileId} name={member.name} generation={member.generation} /></strong> · {member.role === 'LEADER' ? '리더' : member.role === 'CO_LEADER' ? '공동 스터디장' : member.status === 'PENDING' ? '승인 대기' : member.status === 'REMOVED' ? '제거됨' : '멤버'}</span>{group.manager && member.role !== 'LEADER' && <span className="study-group-actions">{member.status === 'PENDING' && <><Button disabled={action.busy} onClick={() => void action.run(() => decideStudyMember(group.id, member.studentId, true))}>승인</Button><Button secondary disabled={action.busy} onClick={() => void action.run(() => decideStudyMember(group.id, member.studentId, false))}>거절</Button></>}{owner && running && member.status === 'APPROVED' && <Button secondary disabled={action.busy} onClick={() => void action.run(() => setCoLeader(group.id, member.studentId, member.role !== 'CO_LEADER'))}>{member.role === 'CO_LEADER' ? '공동 스터디장 해제' : '공동 스터디장 지정'}</Button>}{member.status === 'APPROVED' && (owner || member.role !== 'CO_LEADER') && <Button secondary disabled={action.busy} onClick={() => void action.run(() => removeStudyMember(group.id, member.studentId))}>내보내기</Button>}{member.status === 'REMOVED' && <Button secondary disabled={action.busy} onClick={() => void action.run(() => restoreStudyMember(group.id, member.studentId))}>복원</Button>}</span>}</div>)}
    {owner && !officer && running && others.length > 0 && <form className="study-group-inline" onSubmit={event => void handOver(event)}><label>스터디장 넘기기 <select required value={leaderId} onChange={event => setLeaderId(event.target.value)}><option value="">멤버 고르기</option>{others.map(member => <option key={member.studentId} value={member.studentId ?? ''}>{memberLabel(member.name, member.generation)}</option>)}</select></label><button className="apple-action-secondary" disabled={action.busy || !leaderId}>넘기기</button></form>}
    {officer && <form className="study-group-inline" onSubmit={event => { event.preventDefault(); void action.run(() => replaceStudyLeader(group.id, leaderId)) }}><label>리더 바꾸기 <input required list="study-leader-options" value={leaderId} onChange={event => setLeaderId(event.target.value)} placeholder="정회원 학번" /></label><datalist id="study-leader-options">{others.map(member => <option key={member.studentId} value={member.studentId} label={member.name} />)}</datalist><button className="apple-action-secondary" disabled={action.busy || !leaderId}>변경</button></form>}
    {group.myMembership && group.myMembership.studentId === user?.studentId && group.myMembership.role !== 'LEADER' && <Button secondary disabled={action.busy} onClick={() => void action.run(async () => { await leaveStudyGroup(group.id); clearPrivateGroupQueries(client, group.id) })}>{group.kind === 'CLUB' ? '소모임' : '스터디'} 나가기</Button>}
    {action.error && <p role="alert" className="ui-error">{action.error}</p>}
  </section>
}

export function ManageTab({ group, refresh }: { group: GroupView; refresh: () => void }) {
  const { can } = usePermissions()
  const [ending, setEnding] = useState(false)
  const study = group.kind !== 'CLUB'
  const owner = can('activity.write') || (study && group.leader)
  const canEnd = group.status !== 'ENDED' && owner
  const [draft, setDraft] = useState<(GroupWrite & { version: number }) | null>(null)
  const [tags, setTags] = useState('')
  const action = useAction(refresh)
  function startEdit() {
    void action.run(async () => {
      const latest = await getStudyGroup(group.id)
      setDraft({
        name: latest.name, description: latest.description ?? '', topicTags: latest.topicTags, term: latest.term,
        schedule: latest.schedule ?? '', place: latest.place ?? '', capacity: latest.capacity, version: latest.version, joinMode: latest.joinMode,
        ...(study ? { level: latest.level ?? 'NONE', audience: latest.audience ?? '', preparation: latest.preparation ?? '' } : {}),
      })
      setTags(latest.topicTags.join(', '))
    }, false)
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft) return
    void action.run(async () => {
      await updateStudyGroup(group.id, { ...draft, topicTags: tags.split(',').map(tag => tag.trim()).filter(Boolean) })
      setDraft(null)
    })
  }
  if (!group.manager) return null
  return <div className="study-group-stack">
    {draft ? <form className="study-group-form" onSubmit={save}>
      <h2>스터디 정보 수정</h2>
      <label>이름 <input required value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
      <label>소개 <textarea required value={draft.description} onChange={event => setDraft({ ...draft, description: event.target.value })} /></label>
      {study && <IntroFields value={draft} onChange={patch => setDraft({ ...draft, ...patch })} />}
      <label>주제 태그 <input value={tags} onChange={event => setTags(event.target.value)} /></label>
      <label>학기 <input value={draft.term} onChange={event => setDraft({ ...draft, term: event.target.value })} /></label>
      <label>일정 <input value={draft.schedule} onChange={event => setDraft({ ...draft, schedule: event.target.value })} /></label>
      <label>장소 <input value={draft.place} onChange={event => setDraft({ ...draft, place: event.target.value })} /></label>
      <label>가입 방식 <select value={draft.joinMode ?? 'APPROVAL'} onChange={event => setDraft({ ...draft, joinMode: event.target.value as GroupWrite['joinMode'] })}><option value="OPEN">바로 가입</option><option value="APPROVAL">리더 승인</option><option value="INVITE">초대 링크</option></select></label>
      <label>정원 <input type="number" min="1" value={draft.capacity ?? ''} onChange={event => setDraft({ ...draft, capacity: event.target.value ? Number(event.target.value) : null })} /></label>
      <div className="study-group-actions">
        <button className="apple-action-primary" disabled={action.busy}>정보 저장</button>
        <Button secondary disabled={action.busy} onClick={() => setDraft(null)}>수정 취소</Button>
      </div>
    </form> : <section className={cardClass}><Button secondary disabled={action.busy} onClick={startEdit}>스터디 정보 수정</Button>{study && <p className="study-quiet">{NAMES_SHOWN}</p>}</section>}
    <GroupLook group={group} refresh={refresh} />
    {group.joinMode === 'INVITE' && <section className={cardClass}><h2>초대 링크</h2>
      <p className="group-invite">{`${window.location.origin}${group.kind === 'CLUB' ? '/groups' : '/study/groups'}/${group.id}#invite=${group.inviteCode ?? ''}`}</p>
      <div className="study-group-actions"><Button secondary disabled={action.busy} onClick={() => void action.run(() => rotateInviteCode(group.id))}>코드 새로 만들기</Button></div>
      <p>새로 만들면 이전 링크는 더 이상 쓸 수 없습니다.</p></section>}
    {study && owner && group.status !== 'PROPOSED' && <section className={cardClass}><h2>회차 자료 공개</h2><p>{group.materialsOpen ? '정회원이면 누구나 회차에 올린 파일을 볼 수 있어요. 올린 사람 이름도 보여요.' : '지금은 스터디 멤버와 운영진만 볼 수 있어요. 공개하면 지금까지 회차에 올린 파일도 정회원 모두가 볼 수 있어요. 올린 사람 이름도 보여요.'}</p>
      <div className="study-group-actions"><Button secondary disabled={action.busy} onClick={() => void action.run(() => setMaterialsOpen(group.id, !group.materialsOpen))}>{group.materialsOpen ? '멤버만 보기' : '정회원에게 공개'}</Button></div></section>}
    {can('activity.write') && <section className={cardClass}><h2>노출</h2><p>{group.hidden ? '지금은 목록에서 숨겨져 있습니다.' : '목록에 보입니다.'}</p>
      <div className="study-group-actions"><Button secondary disabled={action.busy} onClick={() => void action.run(() => setStudyGroupHidden(group.id, !group.hidden))}>{group.hidden ? '다시 보이기' : '목록에서 숨기기'}</Button></div></section>}
    <section className={cardClass}><h2>운영 상태</h2><p>현재 {statusLabel(group.status)}</p><div className="study-group-actions">{group.status === 'PROPOSED' && can('activity.write') && <Button disabled={action.busy} onClick={() => void action.run(() => approveStudyGroup(group.id))}>제안 승인 · 모집 시작</Button>}{group.status === 'RECRUITING' && <Button disabled={action.busy} onClick={() => void action.run(() => startStudyGroup(group.id))}>진행 시작</Button>}{canEnd && !ending && <Button secondary disabled={action.busy} onClick={() => study ? setEnding(true) : void action.run(() => endStudyGroup(group.id))}>스터디 종료</Button>}</div>
      {canEnd && ending && <div className="study-round-confirm" role="group" aria-label="스터디 종료 확인">
        <p>스터디를 끝낼까요? 기록은 남고, 여기에서 다시 열 수 없어요.</p>
        <div className="study-group-actions"><Button disabled={action.busy} onClick={() => void action.run(() => endStudyGroup(group.id))}>끝내기</Button><button type="button" autoFocus className="apple-action-secondary" onClick={() => setEnding(false)}>계속하기</button></div>
      </div>}
    </section>
    {action.error && <p role="alert" className="ui-error">{action.error}</p>}
  </div>
}
