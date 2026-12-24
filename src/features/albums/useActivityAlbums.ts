import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '../../contexts/useAuth'
import { ALBUMS_KEY, listAlbums, type AlbumSummary } from '../../services/albumApi'

/**
 * The photo album of each activity, by activity id. The server lists only the albums this viewer may
 * open, so an activity whose photos they may not see is simply missing here. Signed-in viewers only.
 */
export function useActivityAlbums(): Map<number, AlbumSummary> {
  const { user } = useAuth()
  const signedIn = Boolean(user)
  const { data } = useQuery({ queryKey: ALBUMS_KEY, queryFn: () => listAlbums(), enabled: signedIn })
  return useMemo(() => {
    const byActivity = new Map<number, AlbumSummary>()
    if (!signedIn) return byActivity
    for (const album of data ?? []) if (album.activityId != null) byActivity.set(album.activityId, album)
    return byActivity
  }, [data, signedIn])
}
