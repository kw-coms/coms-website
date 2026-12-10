import { request, requestNoContent } from './apiClient'

// Equipment loans and club-room bookings. Members only; registering equipment, deciding loans,
// blocking times and cancelling other people's bookings need the officer role or above.

export type EquipmentItem = { id: number; name: string; description: string; quantity: number; available: boolean; freeNow: number }
export type LoanStatus = 'REQUESTED' | 'APPROVED' | 'REJECTED' | 'RETURNED' | 'CANCELLED'
export type Loan = {
  id: number
  equipmentId: number
  equipmentName: string
  /** Only for those who may manage loans. */
  memberName: string | null
  memberProfileId?: string | null
  memberGeneration?: string | null
  startDate: string
  dueDate: string
  note: string
  status: LoanStatus
  overdue: boolean
  requestedAt: string
  mine: boolean
}
export type RoomBookingStatus = 'REQUESTED' | 'APPROVED' | 'REJECTED' | 'CANCELLED' | 'EXPIRED'
/**
 * `name` is null (and `purpose` empty) when the viewer may not see who booked. Only REQUESTED and APPROVED hold a slot;
 * the other states appear for their owner only.
 */
export type RoomBooking = {
  id: number
  startAt: string
  endAt: string
  name: string | null
  profileId?: string | null
  generation?: string | null
  purpose: string
  mine: boolean
  status: RoomBookingStatus
  rejectReason: string | null
  requestedAt: string
  /** Set on a booking made for a group, to those who may see the name and to the group's members. */
  groupId?: number | null
  groupName?: string | null
}
export type LedGroup = { id: number; name: string; kind: 'STUDY' | 'CLUB' }
export type RoomBlock = { id: number; startAt: string; endAt: string; reason: string }
export type RoomSchedule = { bookings: RoomBooking[]; blocks: RoomBlock[]; canBook: boolean }

const json = (value: unknown) => JSON.stringify(value)
const list = async <T>(path: string): Promise<T[]> => {
  const data = await request(path)
  return Array.isArray(data) ? data : []
}

export const listEquipment = () => list<EquipmentItem>('/api/equipment')
export const createEquipment = (body: { name: string; description: string; quantity: number; available: boolean }): Promise<EquipmentItem> =>
  request('/api/equipment', { method: 'POST', body: json(body) })
/** Only the fields present change. */
export const updateEquipment = (id: number, body: { name?: string; description?: string; quantity?: number; available?: boolean }): Promise<EquipmentItem> =>
  request(`/api/equipment/${id}`, { method: 'PUT', body: json(body) })
export const deleteEquipment = (id: number) => requestNoContent(`/api/equipment/${id}`, { method: 'DELETE' })

export const requestLoan = (body: { equipmentId: number; startDate: string; dueDate: string; note: string }): Promise<Loan> =>
  request('/api/equipment/loans', { method: 'POST', body: json(body) })
export const listMyLoans = () => list<Loan>('/api/equipment/loans/mine')
export const listAllLoans = () => list<Loan>('/api/equipment/loans')
export const cancelLoan = (id: number): Promise<Loan> => request(`/api/equipment/loans/${id}/cancel`, { method: 'POST' })
export const decideLoan = (id: number, action: 'approve' | 'reject' | 'return'): Promise<Loan> =>
  request(`/api/equipment/loans/${id}/${action}`, { method: 'POST' })

export const getRoomSchedule = (from: string, days = 7): Promise<RoomSchedule> => request(`/api/room-bookings?from=${from}&days=${days}`)
export const bookRoom = (body: { startAt: string; endAt: string; purpose: string; groupId?: number }): Promise<RoomBooking> =>
  request('/api/room-bookings', { method: 'POST', body: json(body) })
/** Officers: undecided requests that have not started, oldest first. */
export const listPendingRoomBookings = () => list<RoomBooking>('/api/room-bookings/pending')
export const approveRoomBooking = (id: number): Promise<RoomBooking> => request(`/api/room-bookings/${id}/approve`, { method: 'POST' })
export const rejectRoomBooking = (id: number, reason: string): Promise<RoomBooking> =>
  request(`/api/room-bookings/${id}/reject`, { method: 'POST', body: json({ reason }) })
export const cancelRoomBooking = (id: number) => requestNoContent(`/api/room-bookings/${id}`, { method: 'DELETE' })
export const blockRoom = (body: { startAt: string; endAt: string; reason: string }): Promise<RoomBlock> =>
  request('/api/room-blocks', { method: 'POST', body: json(body) })
export const unblockRoom = (id: number) => requestNoContent(`/api/room-blocks/${id}`, { method: 'DELETE' })
/** Groups the member leads: who a booking can be made for besides themself. */
export const listLedGroups = () => list<LedGroup>('/api/room-bookings/groups')
/** The group's upcoming waiting and approved bookings; members of the group only. */
export const listGroupRoomBookings = (groupId: number) => list<RoomBooking>(`/api/study-groups/${groupId}/room-bookings`)
