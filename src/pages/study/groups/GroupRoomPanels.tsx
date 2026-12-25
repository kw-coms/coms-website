import { useEffect, useRef, useState, type FormEvent } from 'react'
import MemberLink from '../../../components/MemberLink'
import { mergeMessages } from './studyGroupHelpers'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import ErrorState from '../../../components/common/ErrorState'
import { useAuth } from '../../../contexts/useAuth'
import {
  createGroupNotice, deleteGroupMessage, deleteGroupNotice, listGroupMessages, listGroupNotices, postGroupMessage,
  updateGroupNotice, type GroupMessage, type GroupNotice, type GroupView, type NoticeWrite,
} from '../../../services/studyGroupApi'
import { useLeaveGuard } from '../../../hooks/useLeaveGuard'
import { confirmDialog } from '../../../components/common/ConfirmDialog'

// Chat and notices belong to the leader and approved members only; an officer who is not a member gets a 404 from the server.
const canRead = (group: GroupView) => group.myMembership?.status === 'APPROVED'
const isAccessLost = (cause: unknown) => [403, 404].includes((cause as { status?: number } | null)?.status ?? 0)
const when = (iso: string) => iso.slice(5, 16).replace('T', ' ')
const errorText = (cause: unknown) => cause instanceof Error ? cause.message : '요청을 처리하지 못했습니다.'

function useNotices(group: GroupView) {
  const { user } = useAuth()
  return useQuery({ queryKey: ['study', group.id, user?.studentId, 'notices'], queryFn: () => listGroupNotices(group.id), enabled: canRead(group), retry: false })
}

export function PinnedNotices({ group }: { group: GroupView }) {
  const query = useNotices(group)
  const pinned = query.data?.pinned ?? []
  if (pinned.length === 0) return null
  return <section className="study-group-panel group-room-pinned" aria-label="고정 공지">
    {pinned.map(notice => <div key={notice.id}><strong>{notice.title}</strong><p className="study-group-description">{notice.body}</p></div>)}
  </section>
}

function NoticeForm({ initial, busy, error, onSubmit, onCancel }: { initial?: GroupNotice; busy: boolean; error: string; onSubmit: (value: NoticeWrite) => void; onCancel?: () => void }) {
  const [title, setTitle] = useState(initial?.title ?? '')
  const [body, setBody] = useState(initial?.body ?? '')
  const [pinned, setPinned] = useState(initial?.pinned ?? false)
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    onSubmit({ title, body, pinned })
  }
  useLeaveGuard(title !== (initial?.title ?? '') || body !== (initial?.body ?? ''))
  return <form className="study-group-form" onSubmit={submit}>
    <h2>{initial ? '공지 수정' : '공지 쓰기'}</h2>
    <label>제목 <input required maxLength={120} value={title} onChange={event => setTitle(event.target.value)} /></label>
    <label>내용 <textarea required maxLength={5000} rows={4} value={body} onChange={event => setBody(event.target.value)} /></label>
    <label className="group-room-check"><input type="checkbox" checked={pinned} onChange={event => setPinned(event.target.checked)} /> 맨 위에 고정</label>
    {error && <p role="alert" className="ui-error">{error}</p>}
    <div className="study-group-actions"><button className="apple-action-primary" disabled={busy}>{initial ? '수정 저장' : '공지 올리기'}</button>
      {onCancel && <button type="button" className="apple-action-secondary" onClick={onCancel}>취소</button>}</div>
  </form>
}

export function NoticesPanel({ group, focusId }: { group: GroupView; focusId?: number }) {
  const { user } = useAuth()
  const client = useQueryClient()
  const query = useNotices(group)
  const [editing, setEditing] = useState<number | null>(null)
  // Bumped once a notice is up, for an empty form. A failed one keeps its text.
  const [posted, setPosted] = useState(0)
  const [error, setError] = useState('')
  const [more, setMore] = useState<GroupNotice[]>([])
  const [moreHasMore, setMoreHasMore] = useState<boolean | null>(null)
  const reload = () => { setMore([]); setMoreHasMore(null); void client.invalidateQueries({ queryKey: ['study', group.id, user?.studentId, 'notices'] }) }
  const save = useMutation({
    mutationFn: ({ id, value }: { id?: number; value: NoticeWrite }) => id ? updateGroupNotice(group.id, id, value) : createGroupNotice(group.id, value),
    onSuccess: (_, { id }) => { setError(''); if (id) setEditing(null); else setPosted(count => count + 1); reload() },
    onError: cause => setError(errorText(cause)),
  })
  const remove = useMutation({
    mutationFn: (id: number) => deleteGroupNotice(group.id, id),
    onSuccess: reload,
    onError: cause => setError(errorText(cause)),
  })
  const older = useMutation({
    mutationFn: () => listGroupNotices(group.id, (more.length ? more : query.data?.notices ?? []).at(-1)?.id),
    onSuccess: page => { setMore(previous => [...previous, ...page.notices]); setMoreHasMore(page.hasMore) },
    onError: cause => setError(errorText(cause)),
  })
  const hasMore = moreHasMore ?? query.data?.hasMore ?? false
  const items = [...(query.data?.pinned ?? []), ...(query.data?.notices ?? []), ...more]
  const found = focusId !== undefined && items.some(notice => notice.id === focusId)
  // Opened from a notification: page back until the notice shows up; if the list ends without it, it was deleted.
  useEffect(() => {
    if (focusId === undefined || !query.isSuccess || found || !hasMore || older.isPending || older.isError) return
    older.mutate()
  }, [focusId, query.isSuccess, found, hasMore, items.length]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (found) document.getElementById(`group-notice-${focusId}`)?.scrollIntoView({ block: 'center' })
  }, [found, focusId])
  const gone = focusId !== undefined && query.isSuccess && !found && !hasMore
  if (!canRead(group)) return <section className="study-group-panel">참여가 승인되면 공지를 볼 수 있습니다.</section>
  return <div className="study-group-stack">
    {group.manager && <NoticeForm key={`new-${posted}`} busy={save.isPending} error={editing === null ? error : ''} onSubmit={value => save.mutate({ value })} />}
    {query.isPending && <p role="status">공지를 불러오는 중…</p>}
    {query.isError && <ErrorState title="공지를 불러오지 못했습니다." retryLabel="다시 불러오기" onRetry={() => void query.refetch()} />}
    {gone && <p role="status" className="study-group-panel">삭제된 공지예요.</p>}
    {query.isSuccess && items.length === 0 && <section className="study-group-panel">아직 공지가 없습니다.</section>}
    {items.map(notice => editing === notice.id
      ? <NoticeForm key={notice.id} initial={notice} busy={save.isPending} error={error} onSubmit={value => save.mutate({ id: notice.id, value })} onCancel={() => { setEditing(null); setError('') }} />
      : <article id={`group-notice-${notice.id}`} className={`study-group-panel${notice.id === focusId ? ' group-room-focused' : ''}`} aria-current={notice.id === focusId ? 'true' : undefined} key={notice.id}>
        <header className="study-group-round-head"><div><h3>{notice.pinned && <span className="study-group-state">고정</span>} {notice.title}</h3><p><MemberLink profileId={notice.authorProfileId} name={notice.authorName} generation={notice.authorGeneration} /> · {when(notice.createdAt)}</p></div></header>
        <p className="study-group-description">{notice.body}</p>
        {group.manager && <div className="study-group-actions">
          <button type="button" className="apple-action-secondary" onClick={() => { setEditing(notice.id); setError('') }}>수정</button>
          <button type="button" className="apple-action-secondary" disabled={remove.isPending} onClick={async () => { if (await confirmDialog({ message: `'${notice.title}' 공지를 삭제할까요?`, confirmText: '삭제', tone: 'danger' })) remove.mutate(notice.id) }}>삭제</button>
        </div>}
      </article>)}
    {hasMore && <button type="button" className="apple-action-secondary" disabled={older.isPending} onClick={() => older.mutate()}>공지 더 보기</button>}
    {editing === null && !group.manager && error && <p role="alert" className="ui-error">{error}</p>}
  </div>
}

export function ChatPanel({ group, onRead }: { group: GroupView; onRead: () => void }) {
  const { user } = useAuth()
  const client = useQueryClient()
  const allowed = canRead(group)
  const key = ['study', group.id, user?.studentId, 'chat']
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [hasMore, setHasMore] = useState(false)
  const log = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  // The poll position moves forward only from poll responses; a POST result never touches it.
  const since = useRef<number | undefined>(undefined)
  // Ids known to be deleted, kept even for messages not loaded yet so a late history page cannot bring the text back.
  const tombs = useRef(new Set<number>())
  // Polls only while this panel is mounted (the chat tab is open); react-query pauses the interval in a hidden tab.
  const query = useQuery({
    queryKey: key,
    enabled: allowed,
    gcTime: 0,
    staleTime: 0,
    refetchInterval: query => (query.state.error && isAccessLost(query.state.error) ? false : 3000),
    retry: false,
    queryFn: async () => {
      if (since.current === undefined) {
        const first = await listGroupMessages(group.id)
        setHasMore(first.hasMore)
        since.current = first.cursor ?? 0
        return mergeMessages(client.getQueryData<GroupMessage[]>(key) ?? [], first.messages, tombs.current, true)
      }
      // Drain whatever changed since the cursor; each page is merged into the cache as it is now, not as it was when the request began.
      for (let round = 0; round < 5; round += 1) {
        const page = await listGroupMessages(group.id, { since: since.current })
        since.current = page.cursor ?? since.current
        client.setQueryData<GroupMessage[]>(key, previous => mergeMessages(previous ?? [], page.messages, tombs.current, false))
        if (!page.hasMore) break
      }
      return client.getQueryData<GroupMessage[]>(key) ?? []
    },
  })
  // Losing the group (kicked, left, demoted) answers 403/404: stop polling and show nothing of the old room.
  const lost = query.isError && isAccessLost(query.error)
  const items = lost ? [] : query.data ?? []
  const lastId = items.length ? items[items.length - 1].id : 0
  useEffect(() => { if (lastId) onRead() }, [lastId]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const element = log.current
    if (element && stick.current) element.scrollTop = element.scrollHeight
  }, [lastId])
  const send = useMutation({
    mutationFn: (body: string) => postGroupMessage(group.id, body),
    onSuccess: (message, sent) => {
      // What was typed while it was on its way stays.
      setText(current => current === sent ? '' : current); setError('')
      client.setQueryData<GroupMessage[]>(key, previous => mergeMessages(previous ?? [], [message], tombs.current, false))
      stick.current = true
    },
    onError: cause => setError(errorText(cause)),
  })
  const remove = useMutation({
    mutationFn: (id: number) => deleteGroupMessage(group.id, id),
    onSuccess: (_, id) => {
      tombs.current.add(id)
      client.setQueryData<GroupMessage[]>(key, previous => (previous ?? []).map(item => item.id === id ? { ...item, deleted: true, body: null, authorName: null, authorProfileId: null, authorGeneration: null } : item))
    },
    onError: cause => setError(errorText(cause)),
  })
  const older = useMutation({
    mutationFn: () => listGroupMessages(group.id, { before: items[0].id }),
    onSuccess: page => {
      setHasMore(page.hasMore)
      stick.current = false
      client.setQueryData<GroupMessage[]>(key, previous => mergeMessages(previous ?? [], page.messages, tombs.current, true))
    },
    onError: cause => setError(errorText(cause)),
  })
  if (!allowed) return <section className="study-group-panel">참여가 승인되면 대화방을 볼 수 있습니다.</section>
  const ended = group.status === 'ENDED'
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (text.trim() && !send.isPending) send.mutate(text)
  }
  return <section className="study-group-panel group-chat" aria-label="대화방">
    <div className="group-chat-log" role="log" aria-live="polite" aria-label="대화 내용" tabIndex={0} ref={log}
      onScroll={event => { const el = event.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48 }}>
      {hasMore && <button type="button" className="apple-action-secondary" disabled={older.isPending} onClick={() => older.mutate()}>이전 메시지 보기</button>}
      {query.isPending && <p role="status">대화를 불러오는 중…</p>}
      {lost && <p role="alert">더 이상 이 대화방을 볼 수 없습니다.</p>}
      {query.isError && !lost && items.length === 0 && <ErrorState title="대화를 불러오지 못했습니다." retryLabel="다시 불러오기" onRetry={() => void query.refetch()} />}
      {query.isSuccess && !lost && items.length === 0 && <p>아직 대화가 없습니다. 첫 메시지를 보내 보세요.</p>}
      {items.map(message => <div key={message.id} className={`group-chat-message${message.authorProfileId === user?.profileId ? ' is-mine' : ''}`}>
        <div className="group-chat-meta">{!message.deleted && <strong><MemberLink profileId={message.authorProfileId} name={message.authorName ?? ''} generation={message.authorGeneration} /></strong>}<span>{when(message.createdAt)}</span>
          {!message.deleted && !ended && (message.authorProfileId === user?.profileId || group.manager) &&
            <button type="button" className="group-chat-delete" disabled={remove.isPending} onClick={async () => { if (await confirmDialog({ message: '이 메시지를 삭제할까요?', confirmText: '삭제', tone: 'danger' })) remove.mutate(message.id) }} aria-label={`${message.authorName}의 메시지 삭제`}>삭제</button>}
        </div>
        {message.deleted ? <p className="group-chat-deleted">삭제된 메시지입니다</p> : <p className="group-chat-body">{message.body}</p>}
      </div>)}
    </div>
    {ended ? <p>종료된 모임입니다. 대화는 읽기만 할 수 있습니다.</p>
      : <form className="group-chat-form" onSubmit={submit}>
        <label className="group-chat-field">메시지 <textarea value={text} maxLength={1000} rows={2} onChange={event => setText(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); if (text.trim() && !send.isPending) send.mutate(text) } }} /></label>
        <button className="apple-action-primary" disabled={send.isPending || !text.trim()}>보내기</button>
      </form>}
    {error && <p role="alert" className="ui-error">{error}</p>}
  </section>
}
