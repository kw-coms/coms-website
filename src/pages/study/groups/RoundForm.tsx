import { useState, type ChangeEvent, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../../../contexts/useAuth'
import { createStudySession, updateStudySession, uploadStudyMaterial, type GroupView, type SessionWrite, type StudySession } from '../../../services/studyGroupApi'
import { fileReaders, todayKst } from './roundHelpers'
import { GROUPS_KEY } from './studyGroupHelpers'
import { confirmLeave, useLeaveGuard } from '../../../hooks/useLeaveGuard'

type Saved = { id: number; version: number; json: string; hadDue: boolean }
type Pending = { key: number; file: File; error?: string }
let fileKey = 0

function payload(value: { date: string; time: string; place: string; topic: string; notes: string; log: string; links: { label: string; url: string }[]; homework: string; due: string }, dueAt: string | null | undefined): SessionWrite {
  const homework = value.homework.trim()
  return {
    date: value.date, topic: value.topic, notes: value.notes, log: value.log, startTime: value.time, place: value.place.trim(), homework,
    links: value.links.filter(link => link.url.trim()).map(link => ({ url: link.url.trim(), label: link.label.trim() || link.url.trim().slice(8).split('/')[0].slice(0, 120) })),
    // The day is all the form asks for; an untouched day keeps the time it already had.
    ...(homework && value.due ? { homeworkDueAt: dueAt?.startsWith(value.due) ? dueAt : `${value.due}T23:59:00` } : {}),
  }
}

/**
 * One form posts a round. The round is created first and the files follow with its id; when a file fails the round
 * stays, `saved` remembers it, and the next submit updates it (only if something changed) and retries the files.
 */
export default function RoundForm({ group, session, logging = false, onClose, onDone }: { group: GroupView; session?: StudySession; logging?: boolean; onClose: () => void; onDone: (message: string) => void }) {
  const client = useQueryClient()
  const { user } = useAuth()
  const [value, setValue] = useState(() => ({
    date: session?.date ?? todayKst(), time: session?.startTime ?? (session ? '' : group.startTime ?? ''), place: session?.place ?? (session ? '' : group.place ?? ''),
    topic: session?.topic ?? '', notes: session?.notes ?? '', log: session?.log ?? '', links: session?.links ?? [], homework: session?.homework ?? '', due: session?.homeworkDueAt?.slice(0, 10) ?? '',
  }))
  const [saved, setSaved] = useState<Saved | null>(() => session ? { id: session.id, version: session.version, json: JSON.stringify(payload(value, session.homeworkDueAt)), hadDue: Boolean(session.homeworkDueAt) } : null)
  const [files, setFiles] = useState<Pending[]>([])
  // Compared as it would be sent, so an opened but empty row is nothing to lose.
  const written = JSON.stringify(payload(value, session?.homeworkDueAt))
  const [opened] = useState(written)
  useLeaveGuard(files.length > 0 || written !== opened, undefined, 'round')
  const [shown, setShown] = useState({ links: value.links.length > 0, files: false, homework: Boolean(value.homework) })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (patch: Partial<typeof value>) => setValue(current => ({ ...current, ...patch }))
  const setLink = (index: number, patch: { label?: string; url?: string }) => set({ links: value.links.map((link, at) => at === index ? { ...link, ...patch } : link) })
  const failed = files.filter(item => item.error)
  const today = todayKst()
  const held = Boolean(value.log) || value.date < today || (Boolean(session) && value.date === today)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true); setError('')
    try {
      const body = payload(value, session?.homeworkDueAt)
      const json = JSON.stringify(body)
      let current = saved
      if (!current) {
        const created = await createStudySession(group.id, body)
        current = { id: created.id, version: created.version, json, hadDue: Boolean(body.homeworkDueAt) }
      } else if (current.json !== json) {
        const clear = current.hadDue && !body.homeworkDueAt && body.homework ? { clearHomeworkDue: true } : {}
        const updated = await updateStudySession(group.id, current.id, { ...body, ...clear, version: current.version })
        current = { id: current.id, version: updated.version, json, hadDue: Boolean(body.homeworkDueAt) }
      }
      setSaved(current)
      const left: Pending[] = []
      for (const item of files) {
        try { await uploadStudyMaterial(group.id, { title: item.file.name.slice(0, 120), description: '', file: item.file, sessionId: current.id }) }
        catch (cause) { left.push({ ...item, error: cause instanceof Error ? cause.message : '올리지 못했어요.' }) }
      }
      setFiles(left)
      // A meeting confirmed into this round moves with it, so the schedule looks again too.
      for (const key of ['sessions', 'materials', 'events']) void client.invalidateQueries({ queryKey: ['study', group.id, user?.studentId, key] })
      void client.invalidateQueries({ queryKey: GROUPS_KEY })
      if (!left.length) onDone(session ? '회차를 고쳤어요.' : '회차를 올렸어요.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : '저장하지 못했어요.') }
    finally { setBusy(false) }
  }

  function pick(event: ChangeEvent<HTMLInputElement>) {
    const added = [...event.target.files ?? []].map(file => ({ key: ++fileKey, file }))
    setFiles(current => [...current, ...added])
    event.target.value = ''
  }

  const title = session ? '회차 수정' : '회차 올리기'
  return <form className="study-group-form study-round-form" onSubmit={submit} aria-label={title}>
    <h2>{title}</h2>
    <div className="study-round-when">
      <label>날짜 <input type="date" required autoFocus={!logging} value={value.date} onChange={event => set({ date: event.target.value })} /></label>
      <label>시각 <input type="time" value={value.time} onChange={event => set({ time: event.target.value })} /></label>
      <label>장소 <input maxLength={200} value={value.place} onChange={event => set({ place: event.target.value })} /></label>
    </div>
    <label>주제 <input required maxLength={160} value={value.topic} onChange={event => set({ topic: event.target.value })} /></label>
    <label>준비할 것 <textarea rows={2} value={value.notes} onChange={event => set({ notes: event.target.value })} /></label>
    {held && <label>한 일 <textarea rows={4} maxLength={5000} autoFocus={logging} value={value.log} onChange={event => set({ log: event.target.value })} /><small>정회원이면 누구나 읽을 수 있어요.</small></label>}

    {shown.links && <fieldset className="study-round-rows"><legend>링크</legend>
      {value.links.map((link, index) => <div key={index} className="study-round-link-row">
        <input aria-label={`링크 ${index + 1} 이름`} placeholder="이름" maxLength={120} value={link.label} onChange={event => setLink(index, { label: event.target.value })} />
        <input aria-label={`링크 ${index + 1} 주소`} type="url" pattern="https://.+" placeholder="https://" maxLength={500} value={link.url} onChange={event => setLink(index, { url: event.target.value })} />
        <button type="button" className="apple-action-secondary" aria-label={`링크 ${index + 1} 빼기`} onClick={() => set({ links: value.links.filter((_, at) => at !== index) })}>×</button>
      </div>)}
      {value.links.length < 10 && <button type="button" className="apple-action-secondary" onClick={() => set({ links: [...value.links, { label: '', url: '' }] })}>링크 더하기</button>}
    </fieldset>}

    {shown.files && <div className="study-round-rows">
      <label>파일 <input type="file" multiple onChange={pick} /><small>{fileReaders(group, true)}</small></label>
      {files.length > 0 && <ul className="study-group-materials" aria-label="올릴 파일">{files.map(item => <li key={item.key}>
        <span>{item.file.name}{item.error && <span className="ui-error"> · 올리지 못했어요</span>}</span>
        <button type="button" className="apple-action-secondary" aria-label={`${item.file.name} 빼기`} onClick={() => setFiles(current => current.filter(other => other.key !== item.key))}>×</button>
      </li>)}</ul>}
    </div>}

    {shown.homework && <div className="study-round-rows">
      <label>과제 <textarea rows={2} maxLength={5000} value={value.homework} onChange={event => set({ homework: event.target.value })} /></label>
      <label>마감일 <input type="date" value={value.due} onChange={event => set({ due: event.target.value })} /></label>
      {session?.homework && !value.homework.trim() && <p className="ui-error">과제를 비우면 제출 기록도 지워져요.</p>}
    </div>}

    <div className="study-group-actions">
      {!shown.links && <button type="button" className="apple-action-secondary" onClick={() => { setShown(current => ({ ...current, links: true })); set({ links: [{ label: '', url: '' }] }) }}>+ 링크</button>}
      {!shown.files && <button type="button" className="apple-action-secondary" onClick={() => setShown(current => ({ ...current, files: true }))}>+ 파일</button>}
      {!shown.homework && <button type="button" className="apple-action-secondary" onClick={() => setShown(current => ({ ...current, homework: true }))}>+ 과제</button>}
    </div>

    {error && <p role="alert" className="ui-error">{error}</p>}
    {failed.length > 0 && !busy && <p role="alert" className="ui-error">회차는 저장됐어요. 올리지 못한 파일: {failed.map(item => `${item.file.name} (${item.error})`).join(', ')}</p>}
    <div className="study-group-actions">
      <button className="apple-action-primary" disabled={busy}>{busy ? '저장 중…' : failed.length ? '파일 다시 올리기' : session ? '저장' : '올리기'}</button>
      <button type="button" className="apple-action-secondary" disabled={busy} onClick={async () => { if (await confirmLeave('round')) onClose() }}>{(saved && !session) || failed.length ? '닫기' : '취소'}</button>
    </div>
  </form>
}
