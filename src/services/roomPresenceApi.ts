import { request } from './apiClient'

// "지금 403호". Members only; making a new room code needs the right to write club activities.

export type RoomPresence = {
  count: number
  /** "회원" stands for someone who chose to hide their name. */
  people: { name: string }[]
  mePresent: boolean
  meSince: string | null
  hideName: boolean
  /** Always true for those who can see the room at all (associates get 404). */
  canCheckIn: boolean
}

export type RoomCodeStatus = { configured: boolean; rotatedAt: string | null }

export const getRoomPresence = (): Promise<RoomPresence> => request('/api/room/presence')

export const checkInToRoom = (code: string): Promise<RoomPresence> =>
  request('/api/room/check-in', { method: 'POST', body: JSON.stringify({ code }) })

export const checkOutOfRoom = (): Promise<RoomPresence> => request('/api/room/check-out', { method: 'POST' })

export const setRoomHideName = (hideName: boolean): Promise<RoomPresence> =>
  request('/api/room/preference', { method: 'PUT', body: JSON.stringify({ hideName }) })

export const getRoomCodeStatus = (): Promise<RoomCodeStatus> => request('/api/room/code')

/** The plain code comes back only here; the server keeps its hash. */
export const rotateRoomCode = (): Promise<{ code: string; rotatedAt: string }> =>
  request('/api/room/code/rotate', { method: 'POST' })
