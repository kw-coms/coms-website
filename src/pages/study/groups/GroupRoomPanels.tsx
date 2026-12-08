import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import ErrorState from '../../../components/common/ErrorState'
import { useAuth } from '../../../contexts/useAuth'
import {
  createGroupNotice, deleteGroupMessage, deleteGroupNotice, listGroupMessages, listGroupNotices, postGroupMessage,
  updateGroupNotice, type GroupMessage, type GroupNotice, type GroupView, type NoticeWrite,
} from '../../../services/studyGroupApi'

const PAGE = 50
const canRead = (group: GroupView) => group.manager || group.myMembership?.status === 'APPROVED'
const when = (iso: string) => iso.slice(5, 16).replace('T', ' ')
const errorText = (cause: unknown) => cause instanceof Error ? cause.message : '요청을 처리하지 못했습니다.'

function useNotices(group: GroupView) {
  const { user } = useAuth()
  return useQuery({ queryKey: ['study', group.id, user?.studentId, 'notices'], queryFn: () => listGroupNotices(group.id), enabled: canRead(group) })
}

export function PinnedNotices({ group }: { group: GroupView }) {
  const query = useNotices(group)
  const pinned = (query.data ?? []).filter(notice => notice.pinned)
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
    if (!initial) { setTitle(''); setBody(''); setPinned(false) }
  }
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

export function NoticesPanel({ group }: { group: GroupView }) {
  const { user } = useAuth()
  const client = useQueryClient()
  const query = useNotices(group)
  const [editing, setEditing] = useState<number | null>(null)
  const [error, setError] = useState('')
  const save = useMutation({
    mutationFn: ({ id, value }: { id?: number; value: NoticeWrite }) => id ? updateGroupNotice(group.id, id, value) : createGroupNotice(group.id, value),
    onSuccess: () => { setError(''); setEditing(null); void client.invalidateQueries({ queryKey: ['study', group.id, user?.studentId, 'notices'] }) },
    onError: cause => setError(errorText(cause)),
  })
  const remove = useMutation({
    mutationFn: (id: number) => deleteGroupNotice(group.id, id),
    onSuccess: () => void client.invalidateQueries({ queryKey: ['study', group.id, user?.studentId, 'notices'] }),
    onError: cause => setError(errorText(cause)),
  })
  if (!canRead(group)) return <section className="study-group-panel">참여가 승인되면 공지를 볼 수 있습니다.</section>
  return <div className="study-group-stack">
    {group.manager && <NoticeForm busy={save.isPending} error={editing === null ? error : ''} onSubmit={value => save.mutate({ value })} />}
    {query.isPending && <p role="status">공지를 불러오는 중…</p>}
    {query.isError && <ErrorState title="공지를 불러오지 못했습니다." onRetry={() => void query.refetch()} />}
    {query.isSuccess && query.data.length === 0 && <section className="study-group-panel">아직 공지가 없습니다.</section>}
    {query.data?.map(notice => editing === notice.id
      ? <NoticeForm key={notice.id} initial={notice} busy={save.isPending} error={error} onSubmit={value => save.mutate({ id: notice.id, value })} onCancel={() => { setEditing(null); setError('') }} />
      : <article className="study-group-panel" key={notice.id}>
        <header className="study-group-round-head"><div><h3>{notice.pinned && <span className="study-group-state">고정</span>} {notice.title}</h3><p>{notice.authorName} · {when(notice.createdAt)}</p></div></header>
        <p className="study-group-description">{notice.body}</p>
        {group.manager && <div className="study-group-actions">
          <button type="button" className="apple-action-secondary" onClick={() => { setEditing(notice.id); setError('') }}>수정</button>
          <button type="button" className="apple-action-secondary" disabled={remove.isPending} onClick={() => remove.mutate(notice.id)}>삭제</button>
        </div>}
      </article>)}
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
  const since = useRef<string | undefined>(undefined)
  // Polls only while this panel is mounted (the chat tab is open); react-query pauses the interval in a hidden tab.
  const query = useQuery({
    queryKey: key,
    enabled: allowed,
    gcTime: 0,
    staleTime: 0,
    refetchInterval: 3000,
    queryFn: async () => {
      const previous = client.getQueryData<GroupMessage[]>(key) ?? []
      if (previous.length === 0) {
        const first = await listGroupMessages(group.id)
        setHasMore(first.messages.length >= PAGE)
        since.current = first.cursor
        return first.messages
      }
      const page = await listGroupMessages(group.id, { after: previous[previous.length - 1].id, since: since.current })
      since.current = page.cursor
      if (page.messages.length === 0 && page.deletedIds.length === 0) return previous
      const gone = new Set(page.deletedIds)
      return [...previous.map(item => gone.has(item.id) ? { ...item, deleted: true, body: null } : item), ...page.messages]
    },
  })
  const items = query.data ?? []
  const lastId = items.length ? items[items.length - 1].id : 0
  useEffect(() => { if (lastId) onRead() }, [lastId]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const element = log.current
    if (element && stick.current) element.scrollTop = element.scrollHeight
  }, [lastId])
  const send = useMutation({
    mutationFn: (body: string) => postGroupMessage(group.id, body),
    onSuccess: message => {
      setText(''); setError('')
      client.setQueryData<GroupMessage[]>(key, previous => (previous ?? []).some(item => item.id === message.id) ? previous : [...(previous ?? []), message])
      stick.current = true
    },
    onError: cause => setError(errorText(cause)),
  })
  const remove = useMutation({
    mutationFn: (id: number) => deleteGroupMessage(group.id, id),
    onSuccess: (_, id) => client.setQueryData<GroupMessage[]>(key, previous => (previous ?? []).map(item => item.id === id ? { ...item, deleted: true, body: null } : item)),
    onError: cause => setError(errorText(cause)),
  })
  const older = useMutation({
    mutationFn: () => listGroupMessages(group.id, { before: items[0].id }),
    onSuccess: page => {
      setHasMore(page.messages.length >= PAGE)
      stick.current = false
      client.setQueryData<GroupMessage[]>(key, previous => [...page.messages, ...(previous ?? [])])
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
      {query.isError && items.length === 0 && <ErrorState title="대화를 불러오지 못했습니다." onRetry={() => void query.refetch()} />}
      {query.isSuccess && items.length === 0 && <p>아직 대화가 없습니다. 첫 메시지를 보내 보세요.</p>}
      {items.map(message => <div key={message.id} className={`group-chat-message${message.authorStudentId === user?.studentId ? ' is-mine' : ''}`}>
        <div className="group-chat-meta"><strong>{message.authorName}</strong><span>{when(message.createdAt)}</span>
          {!message.deleted && !ended && (message.authorStudentId === user?.studentId || group.manager) &&
            <button type="button" className="group-chat-delete" disabled={remove.isPending} onClick={() => remove.mutate(message.id)} aria-label={`${message.authorName}의 메시지 삭제`}>삭제</button>}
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
