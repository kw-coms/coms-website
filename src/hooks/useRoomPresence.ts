import { useQuery } from '@tanstack/react-query'
import { getRoomPresence } from '../services/roomPresenceApi'

export const ROOM_PRESENCE_KEY = ['room', 'presence']

/**
 * The 403호 QR check-in is switched off for now (2026-12-09: "화면에서만 숨겨주셈 나중에 킬 수 있게"). The server
 * side and the pages stay; with this false no screen shows the room, links to it or asks for it. To bring it back,
 * set it to true and restore tests/e2e/room-presence.spec.js from the commit before the one that added this line.
 */
export const ROOM_CHECK_IN_ENABLED = false

/** Who is in the club room now. Members only: a visitor never asks. */
export function useRoomPresence(enabled: boolean) {
  return useQuery({
    queryKey: ROOM_PRESENCE_KEY,
    queryFn: getRoomPresence,
    enabled: enabled && ROOM_CHECK_IN_ENABLED,
    refetchInterval: 60_000,
    retry: false,
  })
}
