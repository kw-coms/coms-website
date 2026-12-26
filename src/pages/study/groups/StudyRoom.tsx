import { useEffect, useId, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import PageHeading from '../../../components/PageHeading'
import { useAuth } from '../../../contexts/useAuth'
import { usePermissions } from '../../../contexts/usePermissions'
import { listGroupEvents, listStudyMembers, type GroupView } from '../../../services/studyGroupApi'
import StudyGroupCourseProgress from '../progress/StudyGroupCourseProgress'
import { CheckInForm, GroupLine, GroupTabs, IntroTab, ManageTab, MembersTab } from './groupPanels'
import { ChatPanel, NoticesPanel, PinnedNotices } from './GroupRoomPanels'
import { SchedulePanel } from './GroupSchedulePanels'
import { AlbumsPanel } from './GroupAlbumsPanel'
import StudyRounds from './StudyRounds'
import { useRounds } from './groupHooks'
import { runsGroup, STUDY_LIST } from './studyGroupHelpers'
import { dayText, isHttps, listOf, nextMeeting, openHomework, nowKst } from './roundHelpers'
import { GroupHero } from './GroupLook'
import { confirmLeave } from '../../../hooks/useLeaveGuard'

type Tab = '홈' | '회차' | '대화' | '멤버'
const tabs: Tab[] = ['홈', '회차', '대화', '멤버']
const views = { notices: '공지 전체', schedule: '날짜 투표', albums: '사진첩', info: '모임 정보' } as const
type View = keyof typeof views | ''
// How each tab is written in the address (?tab=chat); a page opened from 홈 uses its own key there.
const tabSlug: Record<Tab, string> = { 홈: '', 회차: 'rounds', 대화: 'chat', 멤버: 'members' }
type Picked = { tab: Tab; view: View; round?: number; creating?: boolean; link: string }

const positive = (value: string | null) => { const number = Number(value); return Number.isSafeInteger(number) && number > 0 ? number : undefined }

function Home({ group, onRound, onNewRound, onMembers }: { group: GroupView; onRound: (id: number) => void; onNewRound: () => void; onMembers: () => void }) {
  const { user } = useAuth()
  const client = useQueryClient()
  const approved = group.myMembership?.status === 'APPROVED'
  const rounds = useRounds(group)
  // Confirmed meetings belong to approved full members only.
  const events = useQuery({ queryKey: ['study', group.id, user?.studentId, 'events'], queryFn: () => listGroupEvents(group.id), enabled: approved && user?.role !== 'ASSOCIATE', retry: false })
  const members = useQuery({ queryKey: ['study', group.id, user?.studentId, 'members', group.manager], queryFn: () => listStudyMembers(group.id), enabled: runsGroup(group) })
  const list = listOf(rounds.data)
  const next = nextMeeting(list, events.isError ? [] : listOf(events.data), nowKst())
  const todo = approved && !group.leader && group.status !== 'ENDED' ? openHomework(list) : []
  const waiting = listOf(members.data).filter(member => member.status === 'PENDING').length
  const round = next?.round
  const event = next?.event
  const time = round?.startTime || event?.startsAt.slice(11, 16)
  const place = round?.place || event?.place || group.place
  const canPost = group.manager && (group.status === 'RECRUITING' || group.status === 'ACTIVE')
  return <>
    <section className="study-group-panel study-next" aria-label="다음 모임">
      <span className="study-group-state">{round?.attendanceOpen ? '출석 진행 중' : '다음 모임'}</span>
      {rounds.isPending ? <p role="status">불러오는 중…</p> : next ? <>
        <p className="study-next-when">{dayText(round?.date ?? event!.startsAt)}{time ? ` ${time}` : ''}</p>
        <strong>{round ? `${round.roundNo}회 · ${round.topic}` : event!.title}</strong>
        {place && <p>{place}</p>}
        {round?.attendanceOpen && approved && <CheckInForm group={group} sessionId={round.id} onDone={() => void client.invalidateQueries({ queryKey: ['study', group.id] })} />}
        <div className="study-group-actions">
          {round && <button type="button" className="apple-action-secondary" onClick={() => onRound(round.id)}>회차 보기</button>}
          {group.onlineUrl && isHttps(group.onlineUrl) && <a className="apple-action-secondary study-next-online" href={group.onlineUrl} target="_blank" rel="noopener noreferrer">온라인 접속</a>}
        </div>
      </> : <>
        <p>{rounds.isError ? '회차를 불러오지 못했습니다.' : '예정된 모임이 없어요.'}</p>
        {canPost && <div className="study-group-actions"><button type="button" className="apple-action-primary" onClick={onNewRound}>회차 올리기</button></div>}
      </>}
    </section>
    <PinnedNotices group={group} />
    {members.isError && !members.data && <section className="study-group-panel" aria-label="가입 요청">
      <p role="alert" className="ui-error">가입 요청을 불러오지 못했어요.</p>
      <div className="study-group-actions"><button type="button" className="apple-action-secondary" disabled={members.isFetching} onClick={() => void members.refetch()}>다시 시도</button></div>
    </section>}
    {waiting > 0 && <button type="button" className="study-group-panel study-waiting" onClick={onMembers}>가입 요청 {waiting}건 <span aria-hidden="true">→</span></button>}
    {approved && !group.leader && <section className="study-group-panel" aria-label="내 할 일">
      <h2>내 할 일</h2>
      {todo.length === 0 ? <p className="study-quiet">밀린 과제가 없어요.</p> : <ul className="study-todo">{todo.map(item => <li key={item.id}>
        <button type="button" onClick={() => onRound(item.id)}><strong>{item.homework}</strong><span>{item.roundNo}회{item.homeworkDueAt ? ` · ${dayText(item.homeworkDueAt)}까지` : ''}</span></button>
      </li>)}</ul>}
    </section>}
  </>
}

/** The room of a study for its members and managers: four tabs, and a 관리 button. */
export default function StudyRoom({ group, invite, refresh }: { group: GroupView; invite: string; refresh: () => void }) {
  const tabsId = useId()
  const manageId = useId()
  const { user } = useAuth()
  const { can } = usePermissions()
  const client = useQueryClient()
  // A notification opens the room with ?notice=<id> or ?round=<id>; a later click inside the room wins until the address changes.
  const [params, setParams] = useSearchParams()
  const notice = positive(params.get('notice'))
  const roundParam = positive(params.get('round'))
  const link = notice ? `notice:${notice}` : roundParam ? `round:${roundParam}` : ''
  const [picked, setPicked] = useState<Picked>(() => {
    const slug = params.get('tab') ?? ''
    return { tab: tabs.find(tab => tabSlug[tab] === slug) ?? '홈', view: Object.hasOwn(views, slug) ? slug as View : '', link: '' }
  })
  if (!link && picked.link) setPicked({ ...picked, link: '' })
  const current: Picked = link && picked.link !== link
    ? notice ? { tab: '홈', view: 'notices', link } : { tab: '회차', view: '', round: roundParam, link }
    : picked
  const [managing, setManaging] = useState(false)
  // Leaving the tab drops the form: a round it already saved is in the list, and an empty form would post it twice.
  // The address follows (no history entry), so Back from an album or a reload lands on the same tab.
  const go = async (next: Partial<Picked> & { tab: Tab }) => {
    if ((next.tab !== current.tab || (next.view ?? '') !== current.view) && !(await confirmLeave())) return
    setPicked({ view: '', creating: next.tab === current.tab && current.creating, ...next, link })
    const slug = next.view || tabSlug[next.tab]
    setParams(slug ? { tab: slug } : {}, { replace: true })
  }
  const back = useRef<HTMLButtonElement>(null)
  const opener = useRef<string>('')
  useEffect(() => {
    if (current.view) back.current?.focus({ preventScroll: true })
    else if (opener.current) { document.getElementById(`${tabsId}-open-${opener.current}`)?.focus(); opener.current = '' }
  }, [current.view, tabsId])
  const activeIndex = tabs.indexOf(current.tab)
  const view = current.view
  return <>
    <GroupHero group={group} />
    <PageHeading back={STUDY_LIST} note={<GroupLine group={group} />} action={group.manager && <button type="button" className="apple-action-secondary" aria-expanded={managing} aria-controls={manageId} onClick={() => setManaging(open => !open)}>{managing ? '관리 닫기' : '관리'}</button>}>{group.name}</PageHeading>
    <div id={manageId} className="study-manage">{managing && <ManageTab group={group} refresh={refresh} />}
      {managing && can('activity.write') && <div className="study-group-related"><Link to="/admin?tab=club-forms&category=STUDY">스터디 설문 양식 관리</Link></div>}</div>
    <GroupTabs idBase={tabsId} tabs={tabs} active={current.tab} label="스터디 메뉴" onPick={tab => go({ tab })}
      suffix={item => item === '대화' && group.unreadCount ? ` (${group.unreadCount > 99 ? '99+' : group.unreadCount})` : ''} />
    <div id={`${tabsId}-panel`} role="tabpanel" aria-labelledby={`${tabsId}-${activeIndex}`} tabIndex={0}>
      {current.tab === '홈' && !view && <div className="study-group-stack">
        {group.myMembership?.status !== 'APPROVED' && <IntroTab group={group} refresh={refresh} invite={invite} />}
        <Home group={group} onRound={round => go({ tab: '회차', round })} onNewRound={() => go({ tab: '회차', creating: true })} onMembers={() => go({ tab: '멤버' })} />
        <nav className="study-more" aria-label="더 보기">{(Object.keys(views) as (keyof typeof views)[]).map(key =>
          <button type="button" key={key} id={`${tabsId}-open-${key}`} onClick={() => { opener.current = key; go({ tab: '홈', view: key }) }}>{views[key]}<span aria-hidden="true">→</span></button>)}</nav>
      </div>}
      {current.tab === '홈' && view && <div className="study-group-stack">
        <button ref={back} type="button" className="study-back" onClick={() => go({ tab: '홈' })}>← 홈</button>
        {view === 'notices' && <NoticesPanel group={group} focusId={notice} />}
        {view === 'schedule' && <SchedulePanel group={group} />}
        {view === 'albums' && <AlbumsPanel group={group} />}
        {view === 'info' && <IntroTab group={group} refresh={refresh} invite={invite} />}
      </div>}
      {current.tab === '회차' && <StudyRounds group={group} focusId={current.round} creating={Boolean(current.creating)} onCreating={creating => go({ tab: '회차', round: current.round, creating })} />}
      {current.tab === '대화' && <ChatPanel group={group} onRead={() => { void client.invalidateQueries({ queryKey: ['study-groups'] }); void client.invalidateQueries({ queryKey: ['study', group.id, user?.studentId], exact: true }) }} />}
      {current.tab === '멤버' && <div className="study-group-stack"><MembersTab group={group} refresh={refresh} />
        {user && runsGroup(group) && <StudyGroupCourseProgress key={`${group.id}:${user.studentId}`} groupId={group.id} managerId={String(user.studentId)} />}
      </div>}
    </div>
  </>
}
