import { apiUrl, request, requestNoContent } from './apiClient'

// 수상·대회 기록 and 기수 아카이브. Reading is open to visitors; the server decides what each person may write.

export type RecordCategory = 'ALGORITHM' | 'SECURITY' | 'HACKATHON' | 'CONTEST' | 'OTHER'
export type RecordMedal = 'GOLD' | 'SILVER' | 'BRONZE' | 'NONE'
export type RecordStatus = 'PENDING' | 'APPROVED' | 'REJECTED'

export const RECORD_CATEGORIES: { value: RecordCategory; label: string }[] = [
  { value: 'ALGORITHM', label: '알고리즘' },
  { value: 'SECURITY', label: '보안/CTF' },
  { value: 'HACKATHON', label: '해커톤' },
  { value: 'CONTEST', label: '공모전' },
  { value: 'OTHER', label: '기타' },
]

export const MEDAL_LABEL: Record<RecordMedal, string> = { GOLD: '금', SILVER: '은', BRONZE: '동', NONE: '메달 없음' }

export interface RecordMember {
  /** Null for visitors and for people who are not club members. */
  studentId: string | null
  profileId: string | null
  generation?: string | null
  name: string
}

export interface ClubRecord {
  id: number
  title: string
  category: RecordCategory
  awardedOn: string
  award: string
  medal: RecordMedal
  teamName: string | null
  linkUrl: string | null
  hasPhoto: boolean
  /** Changes whenever the photo does; part of the image URL so a replacement shows at once. */
  photoRev: number | null
  members: RecordMember[]
  status: RecordStatus
  rejectReason: string | null
}

export interface RecordStats {
  total: number
  thisYear: number
  gold: number
  silver: number
  bronze: number
}

export interface RecordOverview {
  records: ClubRecord[]
  stats: RecordStats
}

export interface RecordPayload {
  title: string
  category: RecordCategory
  awardedOn: string
  award: string
  medal: RecordMedal
  teamName: string
  linkUrl: string
  members: { studentId: string; name: string }[]
}

export interface CohortCard {
  generation: string
  year: number | null
  summary: string | null
  hasCover: boolean
  coverRev: number | null
  members: number
  projects: number
  studyGroups: number
  /** Null when the staff have not set the year, so events cannot be placed in this 기수. */
  events: number | null
  awards: number
}

export interface Highlight {
  id: number
  title: string
  sub: string | null
  url: string
}

export interface CohortDetail {
  card: CohortCard
  projects: Highlight[]
  awards: ClubRecord[]
  events: Highlight[]
  albums: Highlight[]
}

export const RECORDS_KEY = ['club-records']
export const COHORTS_KEY = ['club-cohorts']
/** What the server shows depends on who asks, so the answers are cached per audience and signing in refetches. */
export const audienceOf = (user: { role?: string } | null | undefined) => (!user ? 'guest' : user.role === 'ASSOCIATE' ? 'associate' : 'member')

// The revision lets the server answer with a cache that never expires: a new photo has a new address.
const imageQuery = (thumb: boolean, rev?: number | null) => [thumb ? 'thumb=true' : '', rev ? `v=${rev}` : ''].filter(Boolean).join('&')
export const recordPhotoUrl = (id: number, thumb = false, rev?: number | null) => apiUrl(`/api/records/${id}/photo?${imageQuery(thumb, rev)}`)
export const cohortCoverUrl = (generation: string, thumb = false, rev?: number | null) => apiUrl(`/api/cohorts/${encodeURIComponent(generation)}/cover?${imageQuery(thumb, rev)}`)

export const getRecordOverview = (): Promise<RecordOverview> => request('/api/records')
export const listManagedRecords = (): Promise<ClubRecord[]> => request('/api/records/manage')
export const listMyRecords = (): Promise<ClubRecord[]> => request('/api/records/mine')
export const listMemberRecords = (profileId: string): Promise<ClubRecord[]> =>
  request(`/api/records/member/${encodeURIComponent(profileId)}`)

export const createRecord = (payload: RecordPayload): Promise<ClubRecord> =>
  request('/api/records', { method: 'POST', body: JSON.stringify(payload) })
export const submitRecord = (payload: RecordPayload): Promise<ClubRecord> =>
  request('/api/records/submissions', { method: 'POST', body: JSON.stringify(payload) })
export const updateRecord = (id: number, payload: RecordPayload): Promise<ClubRecord> =>
  request(`/api/records/${id}`, { method: 'PUT', body: JSON.stringify(payload) })
export const approveRecord = (id: number): Promise<ClubRecord> => request(`/api/records/${id}/approve`, { method: 'POST' })
export const rejectRecord = (id: number, reason: string): Promise<ClubRecord> =>
  request(`/api/records/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason }) })
export const deleteRecord = (id: number): Promise<void> => requestNoContent(`/api/records/${id}`, { method: 'DELETE' })

export function uploadRecordPhoto(id: number, file: File): Promise<ClubRecord> {
  const body = new FormData()
  body.append('file', file)
  return request(`/api/records/${id}/photo`, { method: 'POST', body })
}

export const removeRecordPhoto = (id: number): Promise<ClubRecord> => request(`/api/records/${id}/photo`, { method: 'DELETE' })

export const listCohorts = (): Promise<CohortCard[]> => request('/api/cohorts')
export const getCohort = (generation: string): Promise<CohortDetail> => request(`/api/cohorts/${encodeURIComponent(generation)}`)
export const updateCohort = (generation: string, payload: { summary: string; year: number | null }): Promise<CohortCard> =>
  request(`/api/cohorts/${encodeURIComponent(generation)}`, { method: 'PUT', body: JSON.stringify(payload) })

export function uploadCohortCover(generation: string, file: File): Promise<CohortCard> {
  const body = new FormData()
  body.append('file', file)
  return request(`/api/cohorts/${encodeURIComponent(generation)}/cover`, { method: 'POST', body })
}

export const removeCohortCover = (generation: string): Promise<CohortCard> =>
  request(`/api/cohorts/${encodeURIComponent(generation)}/cover`, { method: 'DELETE' })
