import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '../../contexts/useAuth'
import { ALBUMS_KEY, listAlbums, type AlbumSummary } from '../../services/albumApi'

/**
 * The photo album of each activity, by activity id. The server lists only the albums this viewer may
 * open, so an activity whose photos they may not see is simply missing here. Null until the list is
 * known, and always for a visitor, who is not asked for it.
 */
export function useActivityAlbums(): Map<number, AlbumSummary> | null {
  const { user } = useAuth()
  const signedIn = Boolean(user)
  const { data } = useQuery({ queryKey: ALBUMS_KEY, queryFn: () => listAlbums(), enabled: signedIn })
  return useMemo(() => {
    if (!signedIn || !data) return null
    const byActivity = new Map<number, AlbumSummary>()
    for (const album of data) if (album.activityId != null) byActivity.set(album.activityId, album)
    return byActivity
  }, [data, signedIn])
}
