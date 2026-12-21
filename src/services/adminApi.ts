import { request, requestNoContent, requestWithTotal } from './apiClient'

export async function listMembers() {
  return request('/api/admin/members')
}

export async function listMembersPage(page: number, size: number, search: string, role: string, status: string) {
  const params = new URLSearchParams({ page: String(page), size: String(size) })
  if (search.trim()) params.set('search', search.trim())
  if (role !== 'ALL') params.set('role', role)
  if (status !== 'ALL') params.set('status', status)
  const result = await requestWithTotal(`/api/admin/members?${params}`)
  return { members: Array.isArray(result.items) ? result.items : [], total: result.total }
}

export async function createMember(payload) {
  const body: Record<string, string> = {
    studentId: payload.studentId,
    name: payload.name,
    email: payload.email,
    password: payload.password,
    generation: payload.generation,
    role: payload.role,
  }
  if (payload.department) body.department = payload.department
  if (payload.phone) body.phone = payload.phone

  return request('/api/admin/members', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export async function getAdminAnalytics() {
  return request('/api/admin/analytics')
}

export async function listLoginAttempts(page: number, size: number, failuresOnly: boolean) {
  const params = new URLSearchParams({ page: String(page), size: String(size), failuresOnly: String(failuresOnly) })
  const result = await requestWithTotal(`/api/admin/login-attempts?${params}`)
  return { attempts: Array.isArray(result.items) ? result.items : [], total: result.total }
}

export async function getLoginAttemptSummary() {
  return request('/api/admin/login-attempts/summary')
}

export async function listAuditLogs(limit = 1000) {
  return request(`/api/admin/audit-logs?limit=${encodeURIComponent(limit)}`)
}

export async function clearAdminCache() {
  return request('/api/admin/cache/clear', { method: 'POST' })
}

export async function listCommunityReports() {
  return request('/api/admin/community/reports')
}

export async function listDeletedCommunityPosts(limit = 300) {
  return request(`/api/admin/community/deleted-posts?limit=${encodeURIComponent(limit)}`)
}

export async function getDeletedCommunityPost(id) {
  return request(`/api/admin/community/deleted-posts/${id}`)
}

export async function restoreDeletedCommunityPost(id) {
  return request(`/api/admin/community/deleted-posts/${id}/restore`, { method: 'POST' })
}

export async function resolveCommunityReport(id, payload) {
  return request(`/api/admin/community/reports/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export async function listRecruitApplications() {
  return request('/api/admin/recruit-applications')
}

export async function updateRecruitApplicationStatus(id, payload) {
  return request(`/api/admin/recruit-applications/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export async function updateMemberRole(id, role) {
  return request(`/api/admin/members/${id}/role`, {
    method: 'PATCH',
    body: JSON.stringify({ role }),
  })
}

export async function listRecruitPromotions() {
  return request('/api/admin/recruit-promotions')
}

export async function updateMemberGeneration(id, generation) {
  return request(`/api/admin/members/${id}/generation`, {
    method: 'PATCH',
    body: JSON.stringify({ generation }),
  })
}

export async function deleteMember(id) {
  return requestNoContent(`/api/admin/members/${id}`, {
    method: 'DELETE',
  })
}

export async function listEligibleMembers() {
  return request('/api/admin/eligible-members')
}

export async function addEligibleMember(payload) {
  return request('/api/admin/eligible-members', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function updateEligibleMember(id, studentId, name, phone, generation, department: string, email: string | null, officerHistory?: string, academicStatus?: string) {
  return requestNoContent(`/api/admin/eligible-members/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({
      studentId,
      name,
      phone: phone || null,
      generation: generation || null,
      department: department ?? '',
      email,
      // Empty string clears the history; an omitted key (undefined is dropped by JSON.stringify) keeps the stored value.
      officerHistory,
      academicStatus,
    }),
  })
}

export async function applyEligibleMemberSuggestion(id: number, memberId: number) {
  return requestNoContent(`/api/admin/roster/${id}/apply-suggestion`, {
    method: 'POST',
    body: JSON.stringify({ memberId }),
  })
}

// 명부에 이메일이 없어 이메일 인증만으로는 본인인지 알 수 없는 가입 신청. 회장이 승인하면 계정이 생기고,
// 거절하면 신청이 지워져 그 명부 자리로 다시 가입할 수 있다.
export async function listPendingSignupApprovals() {
  return request('/api/admin/pending-signups')
}

export async function approvePendingSignup(id: string) {
  return requestNoContent(`/api/admin/pending-signups/${id}/approve`, { method: 'POST' })
}

export async function rejectPendingSignup(id: string) {
  return requestNoContent(`/api/admin/pending-signups/${id}`, { method: 'DELETE' })
}

export async function deleteEligibleMember(id) {
  return requestNoContent(`/api/admin/eligible-members/${id}`, {
    method: 'DELETE',
  })
}

export async function resetMemberPassword(id, password) {
  return request(`/api/admin/members/${id}/password`, {
    method: 'PUT',
    body: JSON.stringify({ password }),
  })
}

export async function listBannedStudents() {
  return request('/api/admin/banned-students')
}

export async function banStudent(studentId, duration) {
  return requestNoContent('/api/admin/banned-students', {
    method: 'POST',
    body: JSON.stringify({ studentId, duration }),
  })
}

export async function unbanStudent(studentId) {
  return requestNoContent(`/api/admin/banned-students/${studentId}`, {
    method: 'DELETE',
  })
}

export async function importEligibleMembers(file) {
  const formData = new FormData()
  formData.append('file', file)

  return request('/api/admin/eligible-members/import', {
    method: 'POST',
    headers: {},
    body: formData,
  })
}
