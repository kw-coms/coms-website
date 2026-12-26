import { request, requestBlob, requestNoContent } from './apiClient'

export type GroupStatus = 'PROPOSED' | 'RECRUITING' | 'ACTIVE' | 'ENDED'
export type GroupKind = 'STUDY' | 'CLUB'
export type JoinMode = 'OPEN' | 'APPROVAL' | 'INVITE'
export type GroupLevel = 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED'
export type GroupCard = { id: number; name: string; topicTags: string[]; schedule: string | null; leaderName: string | null; status: GroupStatus; interestCount?: number | null; kind?: GroupKind; unreadCount?: number | null; joinMode?: JoinMode; level?: GroupLevel | null; hidden?: boolean; leaderProfileId?: string | null; leaderGeneration?: string | null; capacity?: number | null; memberCount?: number | null; myStatus?: 'LEADER' | 'APPROVED' | 'PENDING' | null; nextRound?: NextRound | null; openHomeworkCount?: number | null; removed?: boolean | null; term?: string | null; coLeaders?: CoLeader[] | null; roundsDone?: number | null; myAttendance?: { attended: number; eligible: number } | null; color?: string | null; picture?: { small: string; large: string } | null }
export type CoLeader = { name: string; profileId?: string | null; generation?: string | null }
/** Who took part in a study, as every full member sees it. */
export type Participant = { name: string; role: 'LEADER' | 'CO_LEADER' | 'MEMBER'; profileId?: string | null; generation?: string | null }
export type NextRound = { id: number; roundNo?: number; date: string; topic?: string; startTime?: string | null; place?: string | null }
export type GroupWrite = { name: string; description: string; topicTags: string[]; term: string; schedule: string; place: string; capacity: number | null; leaderStudentId?: string; kind?: GroupKind; joinMode?: JoinMode; scheduleDays?: string[]; startTime?: string; onlineUrl?: string; level?: GroupLevel | 'NONE'; roadmapNodeId?: string; audience?: string; preparation?: string }
export type Interest = { level?: 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED' | null; slots: string[] }
export type InterestSummary = { total: number; levels: Record<string, number>; slots: Record<string, number>; names: { profileId: string; name: string; generation?: string | null }[] | null }
export type Membership = { studentId: string | null; name: string; role: 'LEADER' | 'CO_LEADER' | 'MEMBER'; status: 'PENDING' | 'APPROVED' | 'REMOVED'; joinedAt: string; generation?: string | null; profileId?: string | null }
export type GroupView = GroupCard & { description: string | null; leaderStudentId: string | null; leader: boolean; leaderGeneration?: string | null; leaderProfileId?: string | null; term: string; place: string | null; capacity: number | null; createdBy: string | null; createdAt: string; updatedAt: string; myMembership?: Membership | null; myInterest?: Interest | null; manager: boolean; interestSummary: InterestSummary; version: number; scheduleDays?: string[]; startTime?: string | null; onlineUrl?: string | null; roadmapNodeId?: string | null; inviteCode?: string | null; audience?: string | null; preparation?: string | null; materialsOpen?: boolean; coLeader?: boolean }
export type StudySession = { id: number; groupId: number; roundNo: number; date: string; topic: string; notes: string | null; attendanceSessionId: number | null; attendanceOpen: boolean; attendanceCode: string | null; version: number; startTime?: string | null; place?: string | null; links?: RoundLink[] | null; homework?: string | null; homeworkDueAt?: string | null; homeworkDoneCount?: number | null; homeworkTotal?: number | null; myHomework?: { note: string | null; doneAt: string; late: boolean } | null; log?: string | null }
/** What a full member outside the study may read about a round. */
export type StudyLogEntry = { id: number; roundNo: number; date: string; topic: string; log: string | null; presentCount: number | null; materialCount: number }
export type RoundLink = { label: string; url: string }
export type HomeworkRow = { profileId: string | null; name: string; generation?: string | null; note: string | null; doneAt: string | null; late: boolean }
// On update the server keeps a missing (null) value and clears on '' or [].
export type SessionWrite = { date: string; topic: string; notes: string; startTime?: string; place?: string; links?: RoundLink[]; homework?: string; homeworkDueAt?: string; clearHomeworkDue?: boolean; log?: string }
export type RosterRow = { studentId: string | null; name: string; status: 'PRESENT' | 'ABSENT' | 'LATE' | null; source: 'CODE' | 'MANUAL' | null; checkedAt: string | null; approvedMember: boolean; generation?: string | null; profileId?: string | null }
export type RateRow = { studentId: string; name: string; attended: number; eligible: number; rate: number; generation?: string | null; profileId?: string | null }
export type Material = { id: number; title: string; description: string | null; studyGroupId: number | null; studySessionId: number | null; createdAt?: string; uploadedAt?: string; originalName?: string; uploadedBy?: string | null; uploaderName?: string | null; uploaderProfileId?: string | null; uploaderGeneration?: string | null; byLeader?: boolean | null }

const base = '/api/study-groups'
const groupPath = (id: number) => `${base}/${id}`
const sessionPath = (groupId: number, id: number) => `${groupPath(groupId)}/sessions/${id}`
export const listStudyGroups = (sort = '', kind: GroupKind = 'STUDY'): Promise<GroupCard[]> => {
  const query = [sort && `sort=${sort}`, kind === 'CLUB' && 'kind=CLUB'].filter(Boolean).join('&')
  return request(base + (query ? `?${query}` : ''))
}
export const getStudyGroup = (id: number): Promise<GroupView> => request(groupPath(id))
export const createStudyGroup = (data: GroupWrite, direct = false): Promise<GroupView> => request(base + (direct ? '?direct=true' : ''), { method: 'POST', body: JSON.stringify(data) })
export const updateStudyGroup = (id: number, data: GroupWrite & { version: number }): Promise<GroupView> => request(groupPath(id), { method: 'PUT', body: JSON.stringify(data) })
export const approveStudyGroup = (id: number): Promise<GroupView> => request(`${groupPath(id)}/approve`, { method: 'POST' })
export const startStudyGroup = (id: number): Promise<GroupView> => request(`${groupPath(id)}/start`, { method: 'POST' })
export const endStudyGroup = (id: number): Promise<GroupView> => request(`${groupPath(id)}/end`, { method: 'POST' })
export const replaceStudyLeader = (id: number, studentId: string): Promise<GroupView> => request(`${groupPath(id)}/leader`, { method: 'PUT', body: JSON.stringify({ studentId }) })
export const joinStudyGroup = (id: number, invite?: string): Promise<Membership> => request(`${groupPath(id)}/join`, { method: 'POST', body: invite ? JSON.stringify({ invite }) : undefined })
export const setStudyColor = (id: number, color: string): Promise<GroupView> => request(`${groupPath(id)}/color`, { method: 'PUT', body: JSON.stringify({ color }) })
export const uploadStudyPicture = (id: number, file: Blob): Promise<GroupView> => {
  const body = new FormData()
  body.append('file', file, 'picture.jpg')
  return request(`${groupPath(id)}/picture`, { method: 'POST', body })
}
export const removeStudyPicture = (id: number): Promise<GroupView> => request(`${groupPath(id)}/picture`, { method: 'DELETE' })
export const setStudyGroupHidden = (id: number, hidden: boolean): Promise<GroupView> => request(`${groupPath(id)}/hidden`, { method: 'PUT', body: JSON.stringify({ hidden }) })
export const rotateInviteCode = (id: number): Promise<GroupView> => request(`${groupPath(id)}/invite-code`, { method: 'POST' })
export const leaveStudyGroup = (id: number): Promise<void> => requestNoContent(`${groupPath(id)}/members/me`, { method: 'DELETE' })
export const listStudyMembers = (id: number): Promise<Membership[]> => request(`${groupPath(id)}/members`)
export type MemberCandidate = { studentId: string; name: string; generation: string | null; fullMember: boolean }
export const findStudyMemberCandidates = (id: number, query: string): Promise<MemberCandidate[]> => request(`${groupPath(id)}/member-candidates?query=${encodeURIComponent(query)}`)
export const addStudyMember = (id: number, studentId: string): Promise<Membership> => request(`${groupPath(id)}/members`, { method: 'POST', body: JSON.stringify({ studentId }) })
export const decideStudyMember = (id: number, studentId: string, approved: boolean): Promise<void> => request(`${groupPath(id)}/members/${encodeURIComponent(studentId)}`, { method: 'PUT', body: JSON.stringify({ approved }) })
export const restoreStudyMember = (id: number, studentId: string): Promise<Membership> => request(`${groupPath(id)}/members/${encodeURIComponent(studentId)}/restore`, { method: 'POST' })
export const removeStudyMember = (id: number, studentId: string): Promise<void> => requestNoContent(`${groupPath(id)}/members/${encodeURIComponent(studentId)}`, { method: 'DELETE' })
export const setCoLeader = (id: number, studentId: string, coLeader: boolean): Promise<Membership> => request(`${groupPath(id)}/members/${encodeURIComponent(studentId)}/co-leader`, { method: 'PUT', body: JSON.stringify({ coLeader }) })
export const setMaterialsOpen = (id: number, open: boolean): Promise<GroupView> => request(`${groupPath(id)}/materials-open`, { method: 'PUT', body: JSON.stringify({ open }) })
export const saveStudyInterest = (id: number, interest: Interest): Promise<Interest> => request(`${groupPath(id)}/interest`, { method: 'PUT', body: JSON.stringify(interest) })
export const removeStudyInterest = (id: number): Promise<void> => requestNoContent(`${groupPath(id)}/interest`, { method: 'DELETE' })
export const listStudySessions = (id: number): Promise<StudySession[]> => request(`${groupPath(id)}/sessions`)
export const listStudyParticipants = (id: number): Promise<Participant[]> => request(`${groupPath(id)}/participants`)
export const getStudyLog = (id: number): Promise<StudyLogEntry[]> => request(`${groupPath(id)}/log`)
export const getStudySession = (groupId: number, id: number): Promise<StudySession> => request(sessionPath(groupId, id))
export const createStudySession = (groupId: number, data: SessionWrite): Promise<StudySession> => request(`${groupPath(groupId)}/sessions`, { method: 'POST', body: JSON.stringify(data) })
export const updateStudySession = (groupId: number, id: number, data: SessionWrite & { version: number }): Promise<StudySession> => request(sessionPath(groupId, id), { method: 'PUT', body: JSON.stringify(data) })
export const deleteStudySession = (groupId: number, id: number): Promise<void> => requestNoContent(sessionPath(groupId, id), { method: 'DELETE' })
export const saveMyHomework = (groupId: number, id: number, note?: string): Promise<void> => requestNoContent(`${sessionPath(groupId, id)}/homework/me`, { method: 'PUT', body: JSON.stringify({ note }) })
export const deleteMyHomework = (groupId: number, id: number): Promise<void> => requestNoContent(`${sessionPath(groupId, id)}/homework/me`, { method: 'DELETE' })
export const listHomework = (groupId: number, id: number): Promise<HomeworkRow[]> => request(`${sessionPath(groupId, id)}/homework`)
export const openStudyAttendance = (groupId: number, id: number, minutes: number): Promise<StudySession> => request(`${sessionPath(groupId, id)}/attendance/open`, { method: 'POST', body: JSON.stringify({ minutes }) })
export const closeStudyAttendance = (groupId: number, id: number): Promise<StudySession> => request(`${sessionPath(groupId, id)}/attendance/close`, { method: 'POST' })
export const getStudyRoster = async (groupId: number, id: number): Promise<RosterRow[]> => (await request(`${sessionPath(groupId, id)}/attendance/roster`)).members
export const markStudyAttendance = (groupId: number, id: number, studentId: string, status: 'PRESENT' | 'ABSENT' | 'LATE'): Promise<{ members: RosterRow[] }> => request(`${sessionPath(groupId, id)}/attendance/members/${encodeURIComponent(studentId)}`, { method: 'PUT', body: JSON.stringify({ status }) })
export const getStudyRates = (id: number): Promise<RateRow[]> => request(`${groupPath(id)}/attendance/rates`)
export const downloadStudyRates = (id: number): Promise<Blob> => requestBlob(`${groupPath(id)}/attendance/rates.csv`)
export const listStudyMaterials = (groupId: number, sessionId?: number): Promise<Material[]> => request(`/api/files?studyGroupId=${groupId}${sessionId ? `&studySessionId=${sessionId}` : ''}`)
export const moveStudyMaterial = (id: number, studySessionId: number): Promise<Material> => request(`/api/files/${id}/round`, { method: 'PATCH', body: JSON.stringify({ studySessionId }) })
export const uploadStudyMaterial = (groupId: number, data: { title: string; description: string; file: File; sessionId?: number }): Promise<Material> => {
  const body = new FormData()
  body.append('title', data.title)
  body.append('description', data.description)
  body.append('category', 'GENERAL')
  body.append('file', data.file)
  body.append('studyGroupId', String(groupId))
  if (data.sessionId) body.append('studySessionId', String(data.sessionId))
  return request('/api/files', { method: 'POST', body })
}

export type GroupNotice = { id: number; title: string; body: string; pinned: boolean; authorProfileId: string | null; authorName: string; createdAt: string; updatedAt: string; authorGeneration?: string | null }
export type NoticeWrite = { title: string; body: string; pinned: boolean }
export type GroupMessage = { id: number; authorProfileId: string | null; authorName: string | null; body: string | null; deleted: boolean; createdAt: string; authorGeneration?: string | null }
export type NoticePage = { pinned: GroupNotice[]; notices: GroupNotice[]; hasMore: boolean }
export const listGroupNotices = (id: number, before?: number): Promise<NoticePage> => request(`${groupPath(id)}/notices${before ? `?before=${before}` : ''}`)
export const createGroupNotice = (id: number, data: NoticeWrite): Promise<GroupNotice> => request(`${groupPath(id)}/notices`, { method: 'POST', body: JSON.stringify(data) })
export const updateGroupNotice = (id: number, noticeId: number, data: NoticeWrite): Promise<GroupNotice> => request(`${groupPath(id)}/notices/${noticeId}`, { method: 'PUT', body: JSON.stringify(data) })
export const deleteGroupNotice = (id: number, noticeId: number): Promise<void> => requestNoContent(`${groupPath(id)}/notices/${noticeId}`, { method: 'DELETE' })
/** A tombstone has deleted=true, no body and no author. `cursor` is the poll position (absent on a `before` page). */
export type MessagePage = { messages: GroupMessage[]; cursor: number | null; hasMore: boolean }
export const listGroupMessages = (id: number, cursor: { since?: number; before?: number } = {}): Promise<MessagePage> => {
  const query = cursor.since != null ? `?since=${cursor.since}` : cursor.before ? `?before=${cursor.before}` : ''
  return request(`${groupPath(id)}/messages${query}`)
}
export const postGroupMessage = (id: number, body: string): Promise<GroupMessage> => request(`${groupPath(id)}/messages`, { method: 'POST', body: JSON.stringify({ body }) })
export const deleteGroupMessage = (id: number, messageId: number): Promise<void> => requestNoContent(`${groupPath(id)}/messages/${messageId}`, { method: 'DELETE' })

export type GroupEvent = { id: number; title: string; startsAt: string; place: string | null; pollId: number | null; studySessionId?: number | null }
export type GroupPoll = { id: number; title: string; dates: string[]; startMinute: number; endMinute: number; slotMinutes: number; participantCount: number; answered: boolean; confirmed: boolean }
export const listGroupEvents = (id: number): Promise<GroupEvent[]> => request(`${groupPath(id)}/events`)
export const listGroupPolls = (id: number): Promise<GroupPoll[]> => request(`${groupPath(id)}/polls`)
export const createGroupPoll = (id: number, data: { title: string; description: string; dates: string[]; startMinute: number; endMinute: number }) => request(`${groupPath(id)}/polls`, { method: 'POST', body: JSON.stringify(data) })
export const confirmGroupPoll = (id: number, pollId: number, data: { date: string; startMinute: number; title?: string; place?: string }): Promise<GroupEvent> => request(`${groupPath(id)}/polls/${pollId}/confirm`, { method: 'POST', body: JSON.stringify(data) })
