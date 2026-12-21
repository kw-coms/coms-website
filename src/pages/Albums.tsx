import PageHeading from '../components/PageHeading'
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Globe, Images, Lock, Plus, Trash2, Upload } from 'lucide-react'
import {
  ALBUMS_KEY,
  createAlbum,
  deleteAlbum,
  deleteAlbumPhoto,
  getAlbum,
  listAlbums,
  photoUrl,
  updateAlbum,
  uploadAlbumPhotos,
  type AlbumPhoto,
  type AlbumSummary,
} from '../services/albumApi'
import { useAuth } from '../contexts/useAuth'
import { usePermissions } from '../contexts/usePermissions'
import { canManageContent } from '../utils/roleAccess'
import { showToast } from '../components/common/Toast'
import { confirmDialog } from '../components/common/ConfirmDialog'
import ErrorState from '../components/common/ErrorState'
import PhotoViewer from '../features/albums/PhotoViewer'

/**
 * Event photo albums ("사진첩"). `/albums` lists them, `/albums/:id` is one. Private albums are for
 * signed-in members; the staff can make one public. Regular members add photos.
 */

const MAX_FILE_BYTES = 15 * 1024 * 1024
const detailKey = (id: number | string) => ['albums', String(id)]

export default function Albums() {
  const { id } = useParams()
  return id ? <AlbumView key={id} id={id} /> : <AlbumList />
}

function PageHead({ title, copy, children }: { title: string; copy?: string | null; children?: ReactNode }) {
  return (
    <div className="apple-board-hero px-5 py-6 sm:px-8 sm:py-8">
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div className="min-w-0">
          <span className="coms-icon coms-board-icon" aria-hidden="true"><Images size={22} strokeWidth={2} /></span>
          <PageHeading className="apple-display mt-2 break-words text-4xl sm:text-5xl">{title}</PageHeading>
          {copy && <p className="apple-copy mt-3 max-w-2xl whitespace-pre-line break-words text-base sm:text-lg">{copy}</p>}
        </div>
        {children}
      </div>
    </div>
  )
}

function Visibility({ album }: { album: Pick<AlbumSummary, 'publicAlbum'> }) {
  return (
    <span className="coms-gather-chip is-closed">
      {album.publicAlbum ? <Globe size={12} aria-hidden="true" /> : <Lock size={12} aria-hidden="true" />}
      {album.publicAlbum ? '공개' : '회원 전용'}
    </span>
  )
}

function AlbumList() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const { permissions } = usePermissions()
  const staff = Boolean(user) && canManageContent(permissions)
  const query = useQuery({ queryKey: ALBUMS_KEY, queryFn: () => listAlbums() })
  const [creating, setCreating] = useState(false)
  const albums = query.data ?? []
  // Associates are signed in but still do not get members-only albums; telling them to log in would mislead.
  const associate = user?.role === 'ASSOCIATE'
  const copy = associate
    ? '행사 사진을 한곳에 모았어요. 정회원만 볼 수 있는 사진첩은 보이지 않아요.'
    : '행사 사진을 한곳에 모았어요. 회원 전용 사진첩은 로그인하면 볼 수 있어요.'

  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl space-y-4">
      <section className="apple-board-shell">
        <PageHead title="사진첩" copy={copy}>
          {staff && (
            <button type="button" onClick={() => setCreating((open) => !open)} aria-expanded={creating}
              className="apple-action-primary inline-flex min-h-11 items-center justify-center gap-2 px-5 text-sm max-md:w-full sm:min-h-10">
              <Plus size={15} aria-hidden="true" />
              새 사진첩
            </button>
          )}
        </PageHead>
        {creating && (
          <div className="border-b border-[var(--app-hairline)] p-4 sm:p-6">
            <CreateAlbumForm onCancel={() => setCreating(false)} onCreated={(album) => navigate(`/albums/${album.id}`)} />
          </div>
        )}
        <div className="p-4 sm:p-6">
          {query.isLoading && <p role="status" className="py-10 text-center text-sm text-[var(--app-muted)]">사진첩을 불러오는 중...</p>}
          {query.isError && <ErrorState message={(query.error as Error)?.message || '사진첩을 불러오지 못했습니다.'} onRetry={() => query.refetch()} />}
          {query.isSuccess && albums.length === 0 && (
            <p className="py-10 text-center text-sm text-[var(--app-muted)]">
              {associate ? '볼 수 있는 사진첩이 아직 없습니다. 정회원만 볼 수 있는 사진첩은 보이지 않아요.' : user ? '아직 사진첩이 없습니다.' : '공개된 사진첩이 아직 없습니다. 로그인하면 회원 전용 사진첩도 볼 수 있어요.'}
            </p>
          )}
          {albums.length > 0 && (
            <ul className="album-cards" aria-label="사진첩 목록">
              {albums.map((album) => (
                <li key={album.id}>
                  <Link to={`/albums/${album.id}`} className="album-card">
                    <span className="album-card-cover">
                      {album.coverPhotoId
                        ? <img src={photoUrl(album.coverPhotoId, 'thumb')} alt="" loading="lazy" decoding="async" width={480} height={360} />
                        : <Images size={28} aria-hidden="true" />}
                    </span>
                    <span className="album-card-body">
                      <span className="album-card-title">{album.title}</span>
                      <span className="album-card-meta">사진 {album.photoCount}장 <Visibility album={album} /></span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  )
}

function CreateAlbumForm({ onCancel, onCreated }: { onCancel: () => void; onCreated: (album: AlbumSummary) => void }) {
  const queryClient = useQueryClient()
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [publicAlbum, setPublicAlbum] = useState(false)
  const mutation = useMutation({
    mutationFn: () => createAlbum({ title, description, publicAlbum }),
    onSuccess: (album) => {
      queryClient.invalidateQueries({ queryKey: ALBUMS_KEY })
      onCreated(album)
    },
    onError: (error: Error) => showToast({ message: error.message || '사진첩을 만들지 못했습니다.', tone: 'error' }),
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (title.trim()) mutation.mutate()
  }
  return (
    <form onSubmit={submit} className="space-y-3" aria-label="새 사진첩">
      <label className="block">
        <span className="text-sm font-semibold">제목</span>
        <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} required className="ui-input mt-1 w-full" />
      </label>
      <label className="block">
        <span className="text-sm font-semibold">설명 (선택)</span>
        <textarea value={description} onChange={(event) => setDescription(event.target.value)} maxLength={500} rows={2} className="ui-input mt-1 w-full" />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={publicAlbum} onChange={(event) => setPublicAlbum(event.target.checked)} />
        누구나 볼 수 있게 공개
      </label>
      <div className="flex gap-2">
        <button type="submit" disabled={mutation.isPending || !title.trim()} className="apple-action-primary min-h-11 px-5 text-sm">만들기</button>
        <button type="button" onClick={onCancel} className="apple-action-secondary min-h-11 px-5 text-sm">취소</button>
      </div>
    </form>
  )
}

function AlbumView({ id }: { id: string }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const query = useInfiniteQuery({
    queryKey: detailKey(id),
    queryFn: ({ pageParam }) => getAlbum(id, pageParam),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    retry: false,
  })
  // The viewer follows the photo, not its position, so a refresh or a delete never swaps the picture under it.
  const [viewingId, setViewingId] = useState<number | null>(null)
  const detail = query.data?.pages[0]
  const photos = useMemo(() => query.data?.pages.flatMap((page) => page.photos) ?? [], [query.data])
  const viewing = viewingId === null ? -1 : photos.findIndex((photo) => photo.id === viewingId)

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: detailKey(id) })
    queryClient.invalidateQueries({ queryKey: ALBUMS_KEY })
    queryClient.invalidateQueries({ predicate: (query) => query.queryKey[0] === 'study' && query.queryKey[3] === 'albums' })
  }
  const removePhoto = async (photo: AlbumPhoto) => {
    if (!(await confirmDialog({ message: '이 사진을 지울까요? 되돌릴 수 없어요.', confirmText: '지우기', cancelText: '그대로 두기', tone: 'danger' }))) return
    try {
      await deleteAlbumPhoto(photo.id)
      const at = photos.findIndex((item) => item.id === photo.id)
      setViewingId((photos[at + 1] ?? photos[at - 1])?.id ?? null)
      refresh()
    } catch (error) {
      showToast({ message: (error as Error).message || '사진을 지우지 못했습니다.', tone: 'error' })
    }
  }
  const togglePublic = async () => {
    if (!detail) return
    const next = !detail.album.publicAlbum
    if (next && !(await confirmDialog({ message: '공개하면 로그인하지 않은 사람도 이 사진첩의 사진을 볼 수 있어요. 공개할까요?', confirmText: '공개하기' }))) return
    try {
      await updateAlbum(detail.album.id, { title: detail.album.title, description: detail.album.description ?? '', publicAlbum: next })
      refresh()
    } catch (error) {
      showToast({ message: (error as Error).message || '바꾸지 못했습니다.', tone: 'error' })
    }
  }
  const removeAlbum = async () => {
    if (!detail || !(await confirmDialog({ message: '사진첩과 안의 사진을 모두 지울까요? 되돌릴 수 없어요.', confirmText: '모두 지우기', cancelText: '그대로 두기', tone: 'danger' }))) return
    try {
      await deleteAlbum(detail.album.id)
      navigate(detail.album.groupId != null ? `/groups/${detail.album.groupId}` : '/albums')
      queryClient.removeQueries({ queryKey: detailKey(id) })
      refresh()
    } catch (error) {
      showToast({ message: (error as Error).message || '지우지 못했습니다.', tone: 'error' })
    }
  }

  // A group album that now answers 404/403 (left the group, removed) leaves nothing cached for the next viewer.
  const refused = query.isError && [403, 404].includes(Number((query.error as { status?: number } | null)?.status))
  useEffect(() => {
    if (refused) queryClient.removeQueries({ queryKey: detailKey(id) })
  }, [refused, queryClient, id])
  if (query.isLoading) return <p role="status" className="py-10 text-center text-sm text-[var(--app-muted)]">사진첩을 불러오는 중...</p>
  const groupAlbum = detail?.album.groupId != null
  if (query.isError || !detail) {
    const status = Number((query.error as { status?: number } | null)?.status)
    // The server answers 404 for a private album a viewer may not see, so "missing" and "members only" read alike.
    const hidden = status === 404 || status === 401 || status === 403
    return (
      <div className="mx-auto w-full max-w-3xl space-y-4">
        <p role="alert" className="ui-empty">
          {hidden ? '없거나 정회원만 볼 수 있는 사진첩이에요.' : '사진첩을 불러오지 못했어요.'}
        </p>
        <div className="flex gap-2">
          {hidden && !user && <Link to="/login" state={{ from: { pathname: `/albums/${id}` } }} className="apple-action-primary inline-flex min-h-11 items-center px-5 text-sm">로그인</Link>}
          <Link to="/albums" className="apple-action-secondary inline-flex min-h-11 items-center px-5 text-sm">사진첩 목록</Link>
        </div>
      </div>
    )
  }

  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl space-y-4">
      <div className="flex justify-center sm:justify-start">
        {groupAlbum
          ? <Link to={`/groups/${detail.album.groupId}`} className="apple-action-secondary inline-flex min-h-11 items-center px-4 text-sm">{detail.album.groupName} 모임으로 돌아가기</Link>
          : <Link to="/albums" className="apple-action-secondary inline-flex min-h-11 items-center px-4 text-sm">사진첩 목록</Link>}
      </div>
      <section className="apple-board-shell">
        <PageHead title={detail.album.title} copy={groupAlbum ? [`${detail.album.groupName} 사진첩 · 모임 회원만 볼 수 있어요`, detail.album.description].filter(Boolean).join('\n') : detail.album.description}>
          <div className="flex flex-wrap items-center gap-2">
            {!groupAlbum && <Visibility album={detail.album} />}
            {detail.canManage && (
              <>
                {!groupAlbum && <button type="button" onClick={togglePublic} className="apple-action-secondary min-h-11 px-4 text-sm">
                  {detail.album.publicAlbum ? '회원 전용으로 바꾸기' : '공개하기'}
                </button>}
                <button type="button" onClick={removeAlbum} className="apple-action-secondary inline-flex min-h-11 items-center gap-1.5 px-4 text-sm">
                  <Trash2 size={14} aria-hidden="true" />사진첩 지우기
                </button>
              </>
            )}
          </div>
        </PageHead>
        <div className="space-y-5 p-4 sm:p-6">
          {detail.canUpload && <UploadPanel albumId={detail.album.id} onDone={refresh} />}
          {!detail.canUpload && user && (
            <p className="text-sm text-[var(--app-muted)]">사진은 정회원부터 올릴 수 있어요.</p>
          )}
          {photos.length === 0 ? (
            <p className="py-10 text-center text-sm text-[var(--app-muted)]">아직 올라온 사진이 없어요.</p>
          ) : (
            <ul className="album-grid" aria-label="사진 목록">
              {photos.map((photo, index) => (
                <li key={photo.id}>
                  <button type="button" className="album-thumb" onClick={() => setViewingId(photo.id)}
                    aria-label={`${photo.uploaderName ? `${photo.uploaderName}님이 올린 ` : ''}사진 ${index + 1} 크게 보기`}>
                    <img src={photoUrl(photo.id, 'thumb')} alt="" loading="lazy" decoding="async" width={240} height={240} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {query.hasNextPage && (
            <div className="flex justify-center">
              <button type="button" onClick={() => { void query.fetchNextPage({ cancelRefetch: false }) }} disabled={query.isFetching}
                className="apple-action-secondary min-h-11 px-5 text-sm">
                {query.isFetchingNextPage ? '불러오는 중...' : '더 보기'}
              </button>
            </div>
          )}
          <p className="text-xs leading-5 text-[var(--app-muted)]">
            내 모습이 찍힌 사진을 지우고 싶다면 {groupAlbum ? '모임장' : '운영진'}에게 알려 주세요. 올린 사람은 자기 사진을 직접 지울 수 있어요.
          </p>
        </div>
      </section>
      {viewing >= 0 && (
        <PhotoViewer
          photos={photos}
          index={viewing}
          canDelete={(photo) => photo.mine || detail.canModeratePhotos}
          onIndex={(next) => setViewingId(photos[next]?.id ?? null)}
          onClose={() => setViewingId(null)}
          onDelete={removePhoto}
        />
      )}
    </div>
  )
}

function UploadPanel({ albumId, onDone }: { albumId: number; onDone: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState({ uploaded: 0, total: 0 })
  const [notes, setNotes] = useState<string[]>([])

  const choose = async (list: FileList | null) => {
    const files = Array.from(list ?? [])
    if (input.current) input.current.value = ''
    if (files.length === 0) return
    const messages: string[] = []
    const sendable = files.filter((file) => {
      if (file.size > MAX_FILE_BYTES) { messages.push(`${file.name}: 15MB를 넘어서 건너뛰었어요.`); return false }
      if (!/^image\/(jpeg|png)$/.test(file.type)) { messages.push(`${file.name}: JPEG와 PNG만 올릴 수 있어요.`); return false }
      return true
    })
    setNotes(messages)
    if (sendable.length === 0) return
    setBusy(true)
    setProgress({ uploaded: 0, total: sendable.length })
    let uploaded = 0
    try {
      // 20 per request is the server's ceiling; larger picks go up in batches.
      for (let start = 0; start < sendable.length; start += 20) {
        const result = await uploadAlbumPhotos(albumId, sendable.slice(start, start + 20))
        uploaded += result.uploaded.length
        setProgress({ uploaded, total: sendable.length })
        result.rejected.forEach((item) => messages.push(`${item.filename}: ${item.message}`))
      }
      setNotes([...messages])
      if (uploaded > 0) showToast({ message: `사진 ${uploaded}장을 올렸어요.`, tone: 'success' })
    } catch (error) {
      const done = uploaded > 0 ? ` (앞의 ${uploaded}장은 올라갔어요.)` : ''
      const failure = `${(error as Error).message || '사진을 올리지 못했습니다.'}${done}`
      // 토스트는 사라지므로 어디까지 올라갔는지는 아래 안내 목록에도 남긴다.
      setNotes([...messages, failure])
      showToast({ message: failure, tone: 'error' })
    } finally {
      // Batches that went up before a failure are already in the album: show them either way.
      onDone()
      setBusy(false)
    }
  }

  return (
    <div className="album-upload">
      <input ref={input} id="album-files" type="file" accept="image/jpeg,image/png" multiple className="sr-only" disabled={busy}
        onChange={(event) => { void choose(event.target.files) }} />
      <label htmlFor="album-files" className={`apple-action-primary inline-flex min-h-11 cursor-pointer items-center gap-2 px-5 text-sm${busy ? ' is-busy' : ''}`}
        aria-disabled={busy}>
        <Upload size={15} aria-hidden="true" />
        {busy ? `올리는 중 (${progress.uploaded}/${progress.total})` : '사진 올리기'}
      </label>
      <p className="mt-2 text-xs text-[var(--app-muted)]">JPEG, PNG · 한 장 15MB까지 · 여러 장을 한 번에 고를 수 있어요. 위치 정보는 지워서 저장해요.</p>
      {notes.length > 0 && (
        <ul role="status" className="mt-2 space-y-1 text-sm text-[var(--app-muted)]">
          {notes.map((note, index) => <li key={`${index}-${note}`}>{note}</li>)}
        </ul>
      )}
    </div>
  )
}
