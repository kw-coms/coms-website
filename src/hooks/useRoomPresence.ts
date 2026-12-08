import { useQuery } from '@tanstack/react-query'
import { getRoomPresence } from '../services/roomPresenceApi'

export const ROOM_PRESENCE_KEY = ['room', 'presence']

/** Who is in the club room now. Members only: a visitor never asks. */
export function useRoomPresence(enabled: boolean) {
  return useQuery({
    queryKey: ROOM_PRESENCE_KEY,
    queryFn: getRoomPresence,
    enabled,
    refetchInterval: 60_000,
    retry: false,
  })
}
