import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import ErrorState from '../../../components/common/ErrorState'
import MemberLink from '../../../components/MemberLink'
import { useAuth } from '../../../contexts/useAuth'
import { requestBlob, requestNoContent } from '../../../services/apiClient'
import {
  closeStudyAttendance, deleteMyHomework, deleteStudySession, getStudySession, listHomework, listStudyMaterials,
  moveStudyMaterial, openStudyAttendance, saveMyHomework, uploadStudyMaterial, type GroupView, type Material, type StudySession,
} from '../../../services/studyGroupApi'
import { Button, CheckInForm, RatesList, Roster } from './groupPanels'
import { presentCount, useAction, useRoster, useRounds } from './groupHooks'
import { dayText, fileReaders, isHttps, listOf, newestFirst, nowKst, saveBlob, todayKst } from './roundHelpers'
import { GROUPS_KEY, runsGroup } from './studyGroupHelpers'
import RoundForm from './RoundForm'

/** Text a member typed: only its https addresses become links. */
export function Linked({ text }: { text: string }) {
  return <>{text.split(/(\s+)/).map((part, index) => isHttps(part) ? <a key={index} href={part} target="_blank" rel="noopener noreferrer">{part}</a> : part)}</>
}

/**
 * Whoever runs the study may delete any of its files, a member their own; a reader from outside only downloads.
 * `rounds` are where a file without a round may go; only its managers get them.
 */
function FileRow({ group, item, rounds = [] }: { group: GroupView; item: Material; rounds?: StudySession[] }) {
  const { user } = useAuth()
  const client = useQueryClient()
  const [confirming, setConfirming] = useState(false)
  const [moving, setMoving] = useState(false)
  const [target, setTarget] = useState('')
  const action = useAction(() => {})
  const inside = group.manager || group.myMembership?.status === 'APPROVED'
  const mine = Boolean(user?.profileId && item.uploaderProfileId === user.profileId) || Boolean(user?.studentId && item.uploadedBy === user.studentId)
  const download = () => void action.run(async () => saveBlob(await requestBlob(`/api/files/${item.id}/download`), item.originalName || item.title))
  const remove = () => void action.run(async () => {
    await requestNoContent(`/api/files/${item.id}`, { method: 'DELETE' })
    await client.invalidateQueries({ queryKey: ['study', group.id, user?.studentId, 'materials'] })
  })
  const move = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void action.run(async () => {
      await moveStudyMaterial(item.id, Number(target))
      await client.invalidateQueries({ queryKey: ['study', group.id, user?.studentId, 'materials'] })
    })
  }
  return <li>
    <button type="button" className="study-round-file" disabled={action.busy} onClick={download}><span aria-hidden="true">↓</span> {item.title}<span className="sr-only"> 다운로드</span></button>
    {item.byLeader !== true && item.uploaderName && <span className="study-round-by"><MemberLink profileId={item.uploaderProfileId} name={item.uploaderName} generation={item.uploaderGeneration} dense /></span>}
    {!confirming && !moving && <span className="study-file-tools">
      {rounds.length > 0 && !item.studySessionId && <button type="button" className="study-file-remove" aria-label={`${item.title} 회차로 옮기기`} onClick={() => setMoving(true)}>회차로 옮기기</button>}
      {inside && (runsGroup(group) || mine) && <button type="button" className="study-file-remove" aria-label={`${item.title} 삭제`} onClick={() => setConfirming(true)}>삭제</button>}
    </span>}
    {item.description && <span className="study-round-by">{item.description}</span>}
    {confirming && <span className="study-file-confirm" role="group" aria-label={`${item.title} 삭제 확인`}>
      <span>지울까요?</span>
      <button type="button" className="apple-action-primary" disabled={action.busy} onClick={remove}>삭제하기</button>
      <button type="button" autoFocus className="apple-action-secondary" onClick={() => { setConfirming(false); action.clear() }}>남겨 두기</button>
    </span>}
    {moving && <form className="study-file-confirm" aria-label={`${item.title} 회차로 옮기기`} onSubmit={move}>
      <select required autoFocus aria-label="옮길 회차" value={target} onChange={event => setTarget(event.target.value)}><option value="">회차 고르기</option>{rounds.map(round => <option key={round.id} value={round.id}>{round.roundNo}회 · {round.topic}</option>)}</select>
      <button className="apple-action-primary" disabled={action.busy || !target}>옮기기</button>
      <button type="button" className="apple-action-secondary" onClick={() => { setMoving(false); action.clear() }}>취소</button>
      {group.materialsOpen && <small>{fileReaders(group, true)}</small>}
    </form>}
    {action.error && <span role="alert" className="ui-error">{action.error}</span>}
  </li>
}

function Shelf({ group, title, items, rounds, children }: { group: GroupView; title: string; items: Material[]; rounds?: StudySession[]; children?: ReactNode }) {
  if (!items.length && !children) return null
  return <div className="study-round-shelf"><h4>{title}</h4><ul>{children}{items.map(item => <FileRow key={item.id} group={group} item={item} rounds={rounds} />)}</ul></div>
}

/** The old server says nothing about who uploaded a file, so those are listed as plain 자료. */
export function Materials({ group, items, links, rounds }: { group: GroupView; items: Material[]; links?: ReactNode; rounds?: StudySession[] }) {
  return <>
    <Shelf group={group} title="스터디장 자료" items={items.filter(item => item.byLeader === true)} rounds={rounds}>{links}</Shelf>
    <Shelf group={group} title="멤버 공유" items={items.filter(item => item.byLeader === false)} rounds={rounds} />
    <Shelf group={group} title="자료" items={items.filter(item => item.byLeader == null)} rounds={rounds} />
  </>
}

function ShareForm({ group, sessionId, onClose }: { group: GroupView; sessionId?: number; onClose: () => void }) {
  const { user } = useAuth()
  const client = useQueryClient()
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const action = useAction(() => {})
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!file) return
    await action.run(async () => {
      await uploadStudyMaterial(group.id, { title: title.trim() || file.name.slice(0, 120), description, file, sessionId })
      await client.invalidateQueries({ queryKey: ['study', group.id, user?.studentId, 'materials'] })
      onClose()
    })
  }
  return <form className="study-group-form study-round-sub" onSubmit={submit} aria-label="자료 올리기">
    <label>파일 <input type="file" required onChange={event => setFile(event.target.files?.[0] ?? null)} /><small>{fileReaders(group, Boolean(sessionId))}</small></label>
    <label>제목 (선택) <input maxLength={120} value={title} onChange={event => setTitle(event.target.value)} /></label>
    <label>설명 (선택) <input value={description} onChange={event => setDescription(event.target.value)} /></label>
    <div className="study-group-actions"><button className="apple-action-primary" disabled={action.busy || !file}>자료 올리기</button><button type="button" className="apple-action-secondary" onClick={onClose}>취소</button></div>
    {action.error && <p role="alert" className="ui-error">{action.error}</p>}
  </form>
}

function HomeworkList({ group, sessionId }: { group: GroupView; sessionId: number }) {
  const { user } = useAuth()
  const query = useQuery({ queryKey: ['study', group.id, user?.studentId, 'homework', sessionId], queryFn: () => listHomework(group.id, sessionId), retry: false, staleTime: 0 })
  if (query.isPending) return <p role="status">제출 현황을 불러오는 중…</p>
  if (query.isError) return <ErrorState title="제출 현황을 불러오지 못했습니다." retryLabel="다시 불러오기" onRetry={() => void query.refetch()} />
  if (!query.data.length) return <p>아직 부원이 없어요.</p>
  return <ul className="study-homework-list" aria-label="제출 현황">{query.data.map((row, index) => <li key={row.profileId ?? index}>
    <span><MemberLink profileId={row.profileId} name={row.name} generation={row.generation} dense /></span>
    <span className={`study-homework-mark${row.doneAt ? ' is-done' : ''}`}>{row.doneAt ? row.late ? '늦음' : '완료' : '아직'}</span>
    {row.note && <p><Linked text={row.note} /></p>}
  </li>)}</ul>
}

function Homework({ group, session }: { group: GroupView; session: StudySession }) {
  const { user } = useAuth()
  const client = useQueryClient()
  const [note, setNote] = useState('')
  const [writing, setWriting] = useState(false)
  const [listOpen, setListOpen] = useState(false)
  const mine = session.myHomework
  const member = group.myMembership?.status === 'APPROVED' && !group.leader
  const open = group.status !== 'ENDED'
  // A note goes along only while its field is open: 완료 in a second tab must not empty or bring back the one from the first.
  const change = useMutation({
    mutationFn: (done: boolean) => done ? saveMyHomework(group.id, session.id, writing ? note.trim() : undefined) : deleteMyHomework(group.id, session.id),
    onSuccess: async () => { setWriting(false); await client.invalidateQueries({ queryKey: ['study', group.id, user?.studentId, 'sessions'] }); void client.invalidateQueries({ queryKey: ['study-groups'] }) },
  })
  const due = session.homeworkDueAt
  return <section className="study-homework" aria-label={`${session.roundNo}회 과제`}>
    <div className="study-group-split"><h4>과제</h4>
      {due && <span className="study-homework-due">{dayText(due)}까지{member && !mine && due < nowKst() ? ' · 마감 지남' : ''}</span>}</div>
    <p className="study-group-description"><Linked text={session.homework ?? ''} /></p>
    {member && mine && <p className="study-homework-done" role="status">✓ 완료{mine.late ? ' · 늦음' : ''}</p>}
    {member && mine?.note && !writing && <p className="study-group-description"><Linked text={mine.note} /></p>}
    {member && open && writing && <label className="study-group-field">링크나 메모 <textarea rows={2} maxLength={1000} value={note} onChange={event => setNote(event.target.value)} /></label>}
    {member && open && <div className="study-group-actions">
      {(!mine || writing) && <Button disabled={change.isPending} onClick={() => change.mutate(true)}>{mine ? '메모 저장' : '완료'}</Button>}
      <button type="button" className="apple-action-secondary" aria-expanded={writing} onClick={() => { setNote(mine?.note ?? ''); setWriting(!writing) }}>{writing ? '쓰기 취소' : mine ? '메모 고치기' : '메모 남기기'}</button>
      {mine && <Button secondary disabled={change.isPending} onClick={() => change.mutate(false)}>완료 취소</Button>}
    </div>}
    {change.isError && <p role="alert" className="ui-error">{change.error instanceof Error ? change.error.message : '저장하지 못했어요.'}</p>}
    {session.homeworkTotal != null && <div className="study-group-split"><span>완료 {session.homeworkDoneCount ?? 0}/{session.homeworkTotal}명</span>
      {runsGroup(group) && <button type="button" className="apple-action-secondary" aria-expanded={listOpen} onClick={() => setListOpen(value => !value)}>제출 현황</button>}</div>}
    {runsGroup(group) && listOpen && <HomeworkList group={group} sessionId={session.id} />}
  </section>
}

function Card({ group, session, materials, canEdit, focused, onDeleted, onSaved }: { group: GroupView; session: StudySession; materials: Material[]; canEdit: boolean; focused: boolean; onDeleted: () => void; onSaved: (message: string) => void }) {
  const { user } = useAuth()
  const client = useQueryClient()
  const manage = group.manager
  const ref = useRef<HTMLElement>(null)
  const [edit, setEdit] = useState<StudySession | null>(null)
  const [logging, setLogging] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const action = useAction(() => { void client.invalidateQueries({ queryKey: ['study', group.id, user?.studentId, 'sessions'] }) })
  const attendance = useRoster(group, session, manage, () => { for (const key of ['sessions', 'rates']) void client.invalidateQueries({ queryKey: ['study', group.id, user?.studentId, key] }) })
  useEffect(() => {
    if (!focused) return
    ref.current?.scrollIntoView({ block: 'start' })
    ref.current?.focus({ preventScroll: true })
  }, [focused])
  const startEdit = (log: boolean) => void action.run(async () => {
    const latest = await getStudySession(group.id, session.id)
    setLogging(log)
    setEdit(latest)
  }, false)
  // The meeting is over once its attendance was taken and closed.
  const logMissing = canEdit && runsGroup(group) && !session.log && session.attendanceSessionId != null && !session.attendanceOpen
  const remove = () => void action.run(async () => {
    await deleteStudySession(group.id, session.id)
    for (const key of ['materials', 'events', 'rates']) void client.invalidateQueries({ queryKey: ['study', group.id, user?.studentId, key] })
    void client.invalidateQueries({ queryKey: GROUPS_KEY })
    onDeleted()
  })
  const links = (session.links ?? []).filter(link => isHttps(link.url))
  const headingId = `study-round-${session.id}-title`
  if (edit) return <RoundForm group={group} session={edit} logging={logging} onClose={() => setEdit(null)} onDone={message => { setEdit(null); onSaved(message) }} />
  return <article ref={ref} id={`study-round-${session.id}`} tabIndex={-1} aria-labelledby={headingId} aria-current={focused ? 'true' : undefined} className={`study-group-panel study-round${focused ? ' group-room-focused' : ''}`}>
    <header className="study-group-round-head"><div><h3 id={headingId}>{session.roundNo}회 · {session.topic}</h3>
      <p>{dayText(session.date)}{session.startTime ? ` ${session.startTime}` : ''}{session.place ? ` · ${session.place}` : ''}</p></div>
      {session.attendanceOpen && <span className="study-group-state">출석 진행 중</span>}</header>
    {session.log && <div className="study-round-shelf"><h4>한 일</h4><p className="study-group-description"><Linked text={session.log} /></p></div>}
    {session.notes && <div className="study-round-shelf"><h4>준비할 것</h4><p className="study-group-description"><Linked text={session.notes} /></p></div>}
    <Materials group={group} items={materials} links={links.length ? links.map((link, index) => <li key={`link-${index}`}><a className="study-round-file" href={link.url} target="_blank" rel="noopener noreferrer"><span aria-hidden="true">↗</span> {link.label || link.url}</a></li>) : undefined} />
    {session.homework && <Homework group={group} session={session} />}
    {manage && session.attendanceOpen && session.attendanceCode && <p className="study-group-code">출석 코드 <strong>{session.attendanceCode}</strong></p>}
    {session.attendanceOpen && group.myMembership?.status === 'APPROVED' && <CheckInForm group={group} sessionId={session.id} onDone={attendance.refresh} />}
    <details className="study-round-attendance" open={session.attendanceOpen}>
      <summary><h4>{attendance.query.isSuccess ? `이번 출석 · ${presentCount(attendance.query.data)}명` : '출석'}</h4></summary>
      <Roster group={group} session={session} manage={manage} attendance={attendance} heading={false} />
    </details>
    {sharing && group.status !== 'ENDED' && <ShareForm group={group} sessionId={session.id} onClose={() => setSharing(false)} />}
    <div className="study-group-actions">
      {logMissing && <Button disabled={action.busy} onClick={() => startEdit(true)}>한 일 쓰기</Button>}
      {!sharing && group.status !== 'ENDED' && <Button secondary onClick={() => setSharing(true)}>파일 올리기</Button>}
      {manage && canEdit && !session.attendanceOpen && session.date <= todayKst() && <Button secondary disabled={action.busy} onClick={() => void action.run(() => openStudyAttendance(group.id, session.id, 30))}>출석 열기 (30분)</Button>}
      {manage && session.attendanceOpen && <Button secondary disabled={action.busy} onClick={() => void action.run(() => closeStudyAttendance(group.id, session.id))}>출석 마감</Button>}
      {canEdit && <Button secondary disabled={action.busy} onClick={() => startEdit(false)}>회차 수정</Button>}
      {canEdit && !confirming && <Button secondary onClick={() => setConfirming(true)}>회차 삭제</Button>}
    </div>
    {confirming && <div className="study-round-confirm" role="group" aria-label="회차 삭제 확인">
      <p>{session.roundNo}회를 삭제할까요? {session.homework ? '자료는 남고, 과제 제출 기록은 지워져요.' : '자료는 남아요.'}</p>
      <div className="study-group-actions"><Button disabled={action.busy} onClick={remove}>삭제하기</Button><button type="button" autoFocus className="apple-action-secondary" onClick={() => { setConfirming(false); action.clear() }}>남겨 두기</button></div>
    </div>}
    {action.error && <p role="alert" className="ui-error">{action.error}</p>}
  </article>
}

export default function StudyRounds({ group, focusId, creating, onCreating }: { group: GroupView; focusId?: number; creating: boolean; onCreating: (open: boolean) => void }) {
  const { user } = useAuth()
  const allowed = group.manager || group.myMembership?.status === 'APPROVED'
  const rounds = useRounds(group)
  const materials = useQuery({ queryKey: ['study', group.id, user?.studentId, 'materials', 0], queryFn: () => listStudyMaterials(group.id), enabled: allowed })
  const [message, setMessage] = useState('')
  const [sharing, setSharing] = useState(false)
  const [rates, setRates] = useState(false)
  const status = useRef<HTMLParagraphElement>(null)
  const canEdit = group.manager && (group.status === 'RECRUITING' || group.status === 'ACTIVE')
  // The list may have been read just before the round this address opens was posted.
  const missing = focusId !== undefined && rounds.isSuccess && !listOf(rounds.data).some(item => item.id === focusId)
  const { refetch } = rounds
  useEffect(() => { if (missing) void refetch() }, [missing, focusId, refetch])
  if (!allowed) return <section className="study-group-panel">참여가 승인되면 회차와 출석 명단을 볼 수 있습니다.</section>
  const list = newestFirst(listOf(rounds.data))
  const ids = new Set(list.map(item => item.id))
  const files = listOf(materials.data)
  const loose = files.filter(item => !item.studySessionId || (rounds.isSuccess && !ids.has(item.studySessionId)))
  return <div className="study-group-stack">
    {canEdit && !creating && <div className="study-group-actions"><Button onClick={() => { setMessage(''); onCreating(true) }}>회차 올리기</Button></div>}
    {canEdit && creating && <RoundForm group={group} onClose={() => onCreating(false)} onDone={text => { onCreating(false); setMessage(text) }} />}
    <p ref={status} role="status" tabIndex={-1} className={message ? 'study-group-note' : 'sr-only'}>{message}</p>
    {rounds.isPending && <p role="status">회차를 불러오는 중…</p>}
    {rounds.isError && <ErrorState title="회차를 불러오지 못했습니다." retryLabel="다시 불러오기" onRetry={() => void rounds.refetch()} />}
    {materials.isError && <ErrorState title="자료를 불러오지 못했습니다." retryLabel="다시 불러오기" onRetry={() => void materials.refetch()} />}
    {missing && !rounds.isFetching && <p role="status" className="study-group-panel">삭제된 회차예요.</p>}
    {rounds.isSuccess && list.length === 0 && <section className="study-group-panel">아직 등록된 회차가 없습니다. {canEdit ? '회차 올리기로 첫 모임을 만들어 보세요.' : '스터디장이 회차를 올리면 여기에 나와요.'}</section>}
    {list.map(session => <Card key={session.id} group={group} session={session} canEdit={canEdit} focused={session.id === focusId}
      materials={files.filter(item => item.studySessionId === session.id)} onSaved={setMessage}
      onDeleted={() => { setMessage('회차를 삭제했어요.'); status.current?.focus(); void rounds.refetch() }} />)}
    <section className="study-group-panel study-round" aria-label="회차 없는 자료">
      <div className="study-group-split"><h2>회차 없는 자료</h2>{!sharing && group.status !== 'ENDED' && <Button secondary onClick={() => setSharing(true)}>파일 올리기</Button>}</div>
      {materials.isPending && <p role="status">자료를 불러오는 중…</p>}
      <Materials group={group} items={loose} rounds={group.manager ? list : undefined} />
      {sharing && group.status !== 'ENDED' && <ShareForm group={group} onClose={() => setSharing(false)} />}
    </section>
    {group.manager && <details className="study-group-panel" onToggle={event => setRates(event.currentTarget.open)}><summary>멤버별 출석률</summary>{rates && <RatesList group={group} manage />}</details>}
  </div>
}
