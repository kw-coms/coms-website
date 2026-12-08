import { request, requestBlob } from './apiClient'

export type DuesStatus = 'UNPAID' | 'REPORTED' | 'PAID' | 'EXEMPT'
/** What staff may set. REPORTED is only ever set by the member. */
export type DuesWriteStatus = Exclude<DuesStatus, 'REPORTED'>
export type DuesMine = { periodId: number; name: string; amount: number; dueDate: string; guideText: string | null; status: DuesStatus; paidOn: string | null; paidAmount: number | null; bankName: string | null; accountNumber: string | null; accountHolder: string | null; depositFormat: string | null; reportNote: string | null; reportedAt: string | null }
export type DuesPeriod = { id: number; name: string; amount: number; dueDate: string; guideText: string | null; paid: number; unpaid: number; exempt: number; reported: number; collected: number; lastRemindedOn: string | null; bankName: string | null; accountNumber: string | null; accountHolder: string | null; depositFormat: string | null }
export type DuesRecord = { id: number; memberId: number; studentId: string; name: string; role: string; status: DuesStatus; paidOn: string | null; paidAmount: number | null; memo: string | null; updatedAt: string; reportNote: string | null; reportedAt: string | null; confirmedByName: string | null }
export type DuesDetail = { period: DuesPeriod; records: DuesRecord[] }
export type DuesCandidate = { memberId: number; studentId: string; name: string; role: string; eligible: boolean }
export type DuesHistory = { actorName: string | null; action: string; detail: string | null; createdAt: string }
export type DuesPeriodWrite = { name: string; amount: number; dueDate: string; guideText: string; bankName: string; accountNumber: string; accountHolder: string; depositFormat: string }

const admin = '/api/admin/dues/periods'
const json = (body: unknown) => JSON.stringify(body)
export const getMyDues = (): Promise<DuesMine[]> => request('/api/dues/me')
export const reportDuesPayment = (periodId: number, note: string): Promise<DuesMine> => request(`/api/dues/me/${periodId}/report`, { method: 'POST', body: json({ note }) })
export const listDuesPeriods = (): Promise<DuesPeriod[]> => request(admin)
export const createDuesPeriod = (data: DuesPeriodWrite): Promise<DuesPeriod> => request(admin, { method: 'POST', body: json(data) })
export const updateDuesPeriod = (id: number, data: DuesPeriodWrite): Promise<DuesPeriod> => request(`${admin}/${id}`, { method: 'PUT', body: json(data) })
export const deleteDuesPeriod = (id: number): Promise<unknown> => request(`${admin}/${id}`, { method: 'DELETE' })
export const getDuesDetail = (id: number): Promise<DuesDetail> => request(`${admin}/${id}`)
export const listDuesCandidates = (id: number): Promise<DuesCandidate[]> => request(`${admin}/${id}/candidates`)
export const updateDuesRecords = (id: number, data: { recordIds: number[]; status: DuesWriteStatus; paidOn?: string | null; memo?: string | null; clearMemo?: boolean; expectedReportedAt?: string | null }): Promise<DuesDetail> => request(`${admin}/${id}/records`, { method: 'PUT', body: json(data) })
export const addDuesTargets = (id: number, memberIds: number[]): Promise<DuesDetail> => request(`${admin}/${id}/targets`, { method: 'POST', body: json({ memberIds }) })
export const removeDuesTargets = (id: number, recordIds: number[]): Promise<DuesDetail> => request(`${admin}/${id}/targets/remove`, { method: 'POST', body: json({ recordIds }) })
export const remindDues = (id: number): Promise<{ sent: number }> => request(`${admin}/${id}/remind`, { method: 'POST' })
export const getDuesHistory = (id: number): Promise<DuesHistory[]> => request(`${admin}/${id}/history`)
export const exportDuesCsv = (id: number) => requestBlob(`${admin}/${id}/export.csv`)
export const DUES_STATUS_LABEL: Record<DuesStatus, string> = { UNPAID: '미납', REPORTED: '입금 신고', PAID: '납부', EXEMPT: '면제' }
