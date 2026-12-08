import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Images } from 'lucide-react'
import { ALBUMS_KEY, createAlbum, listAlbums } from '../../services/albumApi'
import { showToast } from '../../components/common/Toast'

/** On an activity: a link to its photo album, or (for the staff) a button that starts one. */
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
  if (album) {
    return (
      <Link to={`/albums/${album.id}`} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[var(--app-accent-text)] underline-offset-2 hover:underline">
        <Images size={15} aria-hidden="true" />
        사진첩 보기 ({album.photoCount}장)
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
