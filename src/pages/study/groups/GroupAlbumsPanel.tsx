import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Images } from 'lucide-react'
import ErrorState from '../../../components/common/ErrorState'
import { useAuth } from '../../../contexts/useAuth'
import { createAlbum, listAlbums, photoUrl, type AlbumSummary } from '../../../services/albumApi'
import type { GroupView } from '../../../services/studyGroupApi'
import { clearPrivateGroupQueries } from './studyGroupHelpers'

// Group albums are for the leader and APPROVED members who are still full members; the server answers 404 to anyone else.
const lostAccess = (cause: unknown) => [403, 404].includes((cause as { status?: number } | null)?.status ?? 0)
const dateOf = (album: AlbumSummary) => (album.eventDate ?? album.createdAt).slice(0, 10)

export function AlbumsPanel({ group }: { group: GroupView }) {
  const { user } = useAuth()
  const client = useQueryClient()
  const allowed = user?.role !== 'ASSOCIATE' && group.myMembership?.status === 'APPROVED'
  const key = ['study', group.id, user?.studentId, 'albums']
  const albums = useQuery({ queryKey: key, queryFn: () => listAlbums(undefined, group.id), enabled: allowed, retry: false })
  const [creating, setCreating] = useState(false)
  const refused = albums.isError && lostAccess(albums.error)
  useEffect(() => { if (refused) clearPrivateGroupQueries(client, group.id) }, [refused, client, group.id])
  if (!allowed || refused) return <section className="study-group-panel">참여가 승인된 정회원만 모임 사진첩을 볼 수 있습니다.</section>
  return <div className="study-group-stack">
    <section className="study-group-panel">
      <div className="study-group-split">
        <div><h2>모임 사진첩</h2><p>이 모임 회원만 볼 수 있어요.</p></div>
        <button type="button" className="apple-action-primary" aria-expanded={creating} onClick={() => setCreating(open => !open)}>새 사진첩</button>
      </div>
      {creating && <CreateForm group={group} onDone={() => { setCreating(false); void client.invalidateQueries({ queryKey: key }) }} />}
      {albums.isPending && <p role="status">사진첩을 불러오는 중…</p>}
      {albums.isError && <ErrorState title="사진첩을 불러오지 못했습니다." retryLabel="다시 불러오기" onRetry={() => void albums.refetch()} />}
      {albums.isSuccess && albums.data.length === 0 && <p>아직 사진첩이 없어요. 첫 사진첩을 만들어 보세요.</p>}
      {albums.data && albums.data.length > 0 && <ul className="album-cards" aria-label="모임 사진첩 목록">
        {albums.data.map(album => <li key={album.id}>
          <Link to={`/albums/${album.id}`} className="album-card">
            <span className="album-card-cover">{album.coverPhotoId
              ? <img src={photoUrl(album.coverPhotoId, 'thumb')} alt="" loading="lazy" decoding="async" width={480} height={360} />
              : <Images size={28} aria-hidden="true" />}</span>
            <span className="album-card-body">
              <span className="album-card-title">{album.title}</span>
              <span className="album-card-meta">사진 {album.photoCount}장 · {dateOf(album)}</span>
            </span>
          </Link>
        </li>)}
      </ul>}
    </section>
  </div>
}

function CreateForm({ group, onDone }: { group: GroupView; onDone: () => void }) {
  const [title, setTitle] = useState('')
  const [date, setDate] = useState('')
  const [error, setError] = useState('')
  const create = useMutation({
    mutationFn: () => createAlbum({ title: title.trim(), groupId: group.id, eventDate: date || undefined }),
    onSuccess: onDone,
    onError: cause => setError(cause instanceof Error ? cause.message : '사진첩을 만들지 못했습니다.'),
  })
  const submit = (event: FormEvent) => { event.preventDefault(); if (title.trim()) create.mutate() }
  return <form className="study-group-inline" onSubmit={submit} aria-label="새 모임 사진첩">
    <label>제목 <input value={title} maxLength={120} required onChange={event => setTitle(event.target.value)} /></label>
    <label>날짜 (선택) <input type="date" value={date} onChange={event => setDate(event.target.value)} /></label>
    <button className="apple-action-primary" disabled={create.isPending || !title.trim()}>만들기</button>
    {error && <p role="alert" className="ui-error">{error}</p>}
  </form>
}
