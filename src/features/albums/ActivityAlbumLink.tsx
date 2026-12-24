import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Images } from 'lucide-react'
import { ALBUMS_KEY, createAlbum, getAlbum, listAlbums, photoUrl } from '../../services/albumApi'
import { showToast } from '../../components/common/Toast'

/** On an activity: a look into its photo album, or (for the staff) a button that starts one. */
export default function ActivityAlbumLink({ activityId, canManage }: { activityId: number; canManage: boolean }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const query = useQuery({ queryKey: [...ALBUMS_KEY, 'activity', activityId], queryFn: () => listAlbums(activityId) })
  const create = useMutation({
    mutationFn: () => createAlbum({ activityId }),
    onSuccess: (album) => {
      queryClient.invalidateQueries({ queryKey: ALBUMS_KEY })
      navigate(`/albums/${album.id}`)
    },
    onError: (error: Error) => showToast({ message: error.message || '사진첩을 만들지 못했습니다.', tone: 'error' }),
  })
  const album = query.data?.[0]
  const photos = useQuery({
    queryKey: [...ALBUMS_KEY, 'preview', album?.id],
    queryFn: () => getAlbum(album.id),
    enabled: Boolean(album?.photoCount),
  }).data?.photos ?? []
  if (album) {
    return (
      <Link to={`/albums/${album.id}`} className="activity-album-link">
        {photos.length > 0 && (
          <span className="activity-album-strip" aria-hidden="true">
            {photos.slice(0, 6).map((photo) => <img key={photo.id} src={photoUrl(photo.id, 'thumb')} alt="" width={480} height={360} loading="lazy" decoding="async" />)}
          </span>
        )}
        <span className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[var(--app-accent-text)] underline-offset-2">
          <Images size={15} aria-hidden="true" />
          사진첩 보기 ({album.photoCount}장)
        </span>
      </Link>
    )
  }
  if (query.isSuccess && canManage) {
    return (
      <button type="button" onClick={() => create.mutate()} disabled={create.isPending}
        className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[var(--app-accent-text)] underline-offset-2 hover:underline">
        <Images size={15} aria-hidden="true" />
        이 활동의 사진첩 만들기
      </button>
    )
  }
  return null
}
