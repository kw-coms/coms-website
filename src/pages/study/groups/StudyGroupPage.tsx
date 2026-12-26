import { useEffect, useId, useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import ErrorState from '../../../components/common/ErrorState'
import PageHeading from '../../../components/PageHeading'
import { useAuth } from '../../../contexts/useAuth'
import { usePermissions } from '../../../contexts/usePermissions'
import {
  closeStudyAttendance, createStudySession, getStudyGroup, getStudySession, listStudySessions, openStudyAttendance,
  updateStudySession, type GroupView, type SessionWrite, type StudySession,
} from '../../../services/studyGroupApi'
import { CLUB_LIST, STUDY_LIST } from './studyGroupHelpers'
import { todayKst } from './roundHelpers'
import { Button, CheckInForm, GroupLine, GroupTabs, IntroTab, ManageTab, MembersTab, RatesList, Roster } from './groupPanels'
import { useAction, useRoster } from './groupHooks'
import { ChatPanel, NoticesPanel, PinnedNotices } from './GroupRoomPanels'
import { NextMeeting, SchedulePanel } from './GroupSchedulePanels'
import { AlbumsPanel } from './GroupAlbumsPanel'
import StudyLog from './StudyLog'
import Participants from './Participants'
import StudyRoom from './StudyRoom'
import { GroupHero } from './GroupLook'
import './studyGroups.css'

// 소모임 tabs. A study's members get their own room (StudyRoom); everyone else in a study gets the intro alone.
type Tab = '소개' | '공지' | '대화' | '일정' | '회차/출석' | '사진첩' | '멤버' | '관리'
const tabs: Tab[] = ['소개', '공지', '대화', '일정', '회차/출석', '사진첩', '멤버', '관리']
const tabSlug: Record<Tab, string> = { 소개: 'info', 공지: 'notices', 대화: 'chat', 일정: 'schedule', '회차/출석': 'rounds', 사진첩: 'albums', 멤버: 'members', 관리: 'manage' }
const cardClass = 'study-group-panel'

function RoundCard({ group, session, canEditRounds, refresh }: { group: GroupView; session: StudySession; canEditRounds: boolean; refresh: () => void }) {
  const { user } = useAuth()
  const manage = group.kind === 'CLUB' ? group.leader : group.manager // CLUB: only the leader manages rounds
  const client = useQueryClient()
  const [draft, setDraft] = useState<(SessionWrite & { version: number }) | null>(null)
  const action = useAction(refresh)
  const attendance = useRoster(group, session, manage, refresh)
  const canOpen = canEditRounds && session.date <= todayKst()
  function startEdit() {
    void action.run(async () => {
      const latest = await getStudySession(group.id, session.id)
      setDraft({ date: latest.date, topic: latest.topic, notes: latest.notes ?? '', version: latest.version })
    }, false)
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft) return
    await action.run(async () => {
      await updateStudySession(group.id, session.id, draft)
      // The meeting confirmed into this round moved with it: the next-meeting card and schedule must look again.
      await client.invalidateQueries({ queryKey: ['study', group.id, user?.studentId, 'events'] })
      setDraft(null)
    })
  }
  return <article className={cardClass}>
    <header className="study-group-round-head"><div><h3>{session.roundNo}회 · {session.topic}</h3><p>{session.date}</p></div>{session.attendanceOpen && <span className="study-group-state">출석 진행 중</span>}</header>
    {session.notes && <p className="study-group-description">{session.notes}</p>}
    {manage && <div className="study-group-actions">
      {canEditRounds && <Button secondary disabled={action.busy} onClick={draft ? () => setDraft(null) : startEdit}>{draft ? '수정 취소' : '회차 수정'}</Button>}
      {!session.attendanceOpen && canOpen && <Button disabled={action.busy} onClick={() => void action.run(() => openStudyAttendance(group.id, session.id, 30))}>출석 열기 (30분)</Button>}
      {session.attendanceOpen && <Button secondary disabled={action.busy} onClick={() => void action.run(() => closeStudyAttendance(group.id, session.id))}>출석 마감</Button>}
    </div>}
    {manage && session.attendanceOpen && session.attendanceCode && <p className="study-group-code">출석 코드 <strong>{session.attendanceCode}</strong></p>}
    {canEditRounds && draft && <form className="study-group-form" onSubmit={save}>
      <label>날짜 <input type="date" required value={draft.date} onChange={event => setDraft({ ...draft, date: event.target.value })} /></label>
      <label>주제 <input required value={draft.topic} onChange={event => setDraft({ ...draft, topic: event.target.value })} /></label>
      <label>메모 <textarea value={draft.notes} onChange={event => setDraft({ ...draft, notes: event.target.value })} /></label>
      <button className="apple-action-primary" disabled={action.busy}>저장</button>
    </form>}
    {session.attendanceOpen && group.myMembership?.status === 'APPROVED' && <CheckInForm group={group} sessionId={session.id} onDone={attendance.refresh} />}
    {action.error && <p role="alert" className="ui-error">{action.error}</p>}
    <Roster group={group} session={session} manage={manage} attendance={attendance} />
  </article>
}

function RoundsTab({ group, refresh }: { group: GroupView; refresh: () => void }) {
  const { user } = useAuth()
  const manage = group.kind === 'CLUB' ? group.leader : group.manager // CLUB: only the leader manages rounds
  const query = useQuery({ queryKey: ['study', group.id, user?.studentId, 'sessions'], queryFn: () => listStudySessions(group.id), enabled: Boolean(group.manager || group.myMembership?.status === 'APPROVED') })
  const client = useQueryClient()
  const refreshRates = () => void client.invalidateQueries({ queryKey: ['study', group.id, user?.studentId, 'rates'] })
  const [draft, setDraft] = useState<SessionWrite>({ date: todayKst(), topic: '', notes: '' })
  const action = useAction(() => { void query.refetch(); refreshRates(); refresh() })
  async function create(event: FormEvent<HTMLFormElement>) { event.preventDefault(); await action.run(async () => { await createStudySession(group.id, draft); setDraft({ ...draft, topic: '', notes: '' }) }) }
  const canEditRounds = manage && (group.status === 'RECRUITING' || group.status === 'ACTIVE')
  if (!group.manager && group.myMembership?.status !== 'APPROVED') return <section className={cardClass}>참여가 승인되면 회차와 출석 명단을 볼 수 있습니다.</section>
  return <div className="study-group-stack">
    {canEditRounds && <form className="study-group-form" onSubmit={create}><h2>회차 만들기</h2><label>날짜 <input type="date" required value={draft.date} onChange={event => setDraft({ ...draft, date: event.target.value })} /></label><label>주제 <input required maxLength={120} value={draft.topic} onChange={event => setDraft({ ...draft, topic: event.target.value })} /></label><label>메모 <textarea value={draft.notes} onChange={event => setDraft({ ...draft, notes: event.target.value })} /></label><button className="apple-action-primary" disabled={action.busy}>회차 추가</button>{action.error && <p role="alert" className="ui-error">{action.error}</p>}</form>}
    {query.isPending && <p role="status">회차를 불러오는 중…</p>}{query.isError && <ErrorState title="회차를 불러오지 못했습니다." retryLabel="다시 불러오기" onRetry={() => void query.refetch()} />}
    {query.isSuccess && query.data.length === 0 && <section className={cardClass}>아직 등록된 회차가 없습니다.</section>}
    {query.data?.map(session => <RoundCard key={session.id} group={group} session={session} canEditRounds={canEditRounds} refresh={() => { void query.refetch(); refreshRates() }} />)}
    {manage && <section className={cardClass}><RatesList group={group} manage={manage} /></section>}
  </div>
}

function GroupHead({ group }: { group: GroupView }) {
  return <><GroupHero group={group} /><PageHeading back={group.kind === 'CLUB' ? CLUB_LIST : STUDY_LIST} note={<GroupLine group={group} />}>{group.name}</PageHeading></>
}

export default function StudyGroupPage() {
  const id = Number(useParams().groupId)
  const tabsId = useId()
  // A notice notification opens the group with ?notice=<id>: land on the notice tab and bring that notice into view.
  const [params, setParams] = useSearchParams()
  // An invite code travels in the address fragment, which the browser never sends to a server. It is read once and dropped from the address.
  const [invite] = useState(() => new URLSearchParams(window.location.hash.replace(/^#/, '')).get('invite') ?? '')
  useEffect(() => { if (window.location.hash.includes('invite=')) window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search) }, [])
  const noticeParam = Number(params.get('notice'))
  const focusNotice = Number.isSafeInteger(noticeParam) && noticeParam > 0 ? noticeParam : undefined
  // The open tab is kept in the address, so Back from an album or a reload lands on it.
  const tab: Tab = focusNotice ? '공지' : tabs.find(item => tabSlug[item] === params.get('tab')) ?? '소개'
  const setTab = (next: Tab) => { if (next !== tab) setParams(next === '소개' ? {} : { tab: tabSlug[next] }, { replace: true }) }
  const client = useQueryClient()
  const { user } = useAuth()
  const { can } = usePermissions()
  const query = useQuery({ queryKey: ['study', id, user?.studentId], queryFn: () => getStudyGroup(id), enabled: Number.isSafeInteger(id) && id > 0 })
  const data = query.isError && [403, 404].includes((query.error as { status?: number } | null)?.status ?? 0) ? undefined : query.data
  const onClubPath = useLocation().pathname.startsWith('/groups')
  const club = data?.kind === 'CLUB'
  // The server closes the rooms below USER, also to an approved member who became an associate.
  const inRoom = data?.manager || (data?.myMembership?.status === 'APPROVED' && user?.role !== 'ASSOCIATE')
  const visibleTabs = tabs.filter(item => data?.manager || item !== '관리')
  const activeTab = visibleTabs.includes(tab) ? tab : visibleTabs[0]
  const activeIndex = visibleTabs.indexOf(activeTab)
  const refresh = () => { void client.invalidateQueries({ queryKey: ['study', id] }); void client.invalidateQueries({ queryKey: ['study-groups'] }) }
  if (data && club !== onClubPath) return <Navigate to={`${club ? '/groups' : '/study/groups'}/${id}`} replace />
  if (!Number.isSafeInteger(id) || id <= 0) return <main className="study-groups-page"><div className="study-groups-inner"><PageHeading back={onClubPath ? CLUB_LIST : STUDY_LIST}>{onClubPath ? '소모임' : '스터디 모임'}</PageHeading><p role="alert">주소가 올바르지 않습니다.</p></div></main>
  return <main className="study-groups-page"><div className="study-groups-inner">
    {!data && <PageHeading back={onClubPath ? CLUB_LIST : STUDY_LIST}>{onClubPath ? '소모임' : '스터디 모임'}</PageHeading>}
    {query.isPending && <p role="status">스터디를 불러오는 중…</p>}{query.isError && <ErrorState title="스터디를 불러오지 못했습니다." retryLabel="다시 불러오기" onRetry={() => void query.refetch()} />}
    {data && !club && inRoom && <StudyRoom key={id} group={data} invite={invite} refresh={refresh} />}
    {data && !club && !inRoom && <><GroupHead group={data} />
      <IntroTab group={data} refresh={refresh} invite={invite} log={data.status !== 'PROPOSED' && <><Participants group={data} /><StudyLog group={data} /></>} /></>}
    {data && club && <><GroupHead group={data} />
      <NextMeeting group={data} />
      <PinnedNotices group={data} />
      <GroupTabs idBase={tabsId} tabs={visibleTabs} active={activeTab} label="소모임 메뉴" onPick={setTab}
        suffix={item => item === '대화' && data.unreadCount ? ` (${data.unreadCount > 99 ? '99+' : data.unreadCount})` : ''} />
      <div id={`${tabsId}-panel`} role="tabpanel" aria-labelledby={`${tabsId}-${activeIndex}`} tabIndex={0}>
        {activeTab === '소개' && <><IntroTab group={data} refresh={refresh} invite={invite} />{can('activity.write') && <div className="study-group-related"><Link to="/admin?tab=club-forms&category=STUDY">스터디 설문 양식 관리</Link></div>}</>}
        {activeTab === '공지' && <NoticesPanel group={data} focusId={focusNotice} />}
        {activeTab === '대화' && <ChatPanel group={data} onRead={() => { void client.invalidateQueries({ queryKey: ['study-groups'] }); void client.invalidateQueries({ queryKey: ['study', id, user?.studentId], exact: true }) }} />}
        {activeTab === '일정' && <SchedulePanel group={data} />}
        {activeTab === '회차/출석' && <RoundsTab group={data} refresh={refresh} />}
        {activeTab === '사진첩' && <AlbumsPanel group={data} />}
        {activeTab === '멤버' && <MembersTab group={data} refresh={refresh} />}
        {activeTab === '관리' && <ManageTab group={data} refresh={refresh} />}
      </div>
    </>}
  </div></main>
}
