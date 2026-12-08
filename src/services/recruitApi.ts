import { request, requestBlob, requestNoContent } from './apiClient'

export async function submitRecruitApplication(payload) {
  return request('/api/recruit/apply', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function lookupRecruitStatus(payload) {
  return request('/api/recruit/status', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export const RECRUIT_FAQ_QUERY_KEY = ['recruit-faq']
export const RECRUIT_ALERTS_QUERY_KEY = ['admin', 'recruit-alerts']

export type RecruitFaqItem = { question: string; answer: string }

export function listRecruitFaq(): Promise<RecruitFaqItem[]> {
  return request('/api/recruit/faq')
}

export function saveRecruitFaq(items: RecruitFaqItem[]): Promise<RecruitFaqItem[]> {
  return request('/api/admin/recruit-faq', { method: 'PUT', body: JSON.stringify({ items }) })
}

export function subscribeRecruitAlert(payload: { email: string; name: string; consent: boolean }): Promise<{ message: string }> {
  return request('/api/recruit-alerts', { method: 'POST', body: JSON.stringify(payload) })
}

export function confirmRecruitAlert(token: string): Promise<{ message: string }> {
  return request(`/api/recruit-alerts/confirm?token=${encodeURIComponent(token)}`, { method: 'POST' })
}

export function describeRecruitAlertUnsubscribe(token: string): Promise<{ active: boolean }> {
  return request(`/api/recruit-alerts/unsubscribe?token=${encodeURIComponent(token)}`)
}

export function unsubscribeRecruitAlert(token: string): Promise<{ message: string }> {
  return request(`/api/recruit-alerts/unsubscribe?token=${encodeURIComponent(token)}`, { method: 'POST' })
}

export type RecruitAlertRow = {
  id: number
  email: string
  name: string
  confirmed: boolean
  createdAt: string
  confirmedAt: string | null
  notifiedAt: string | null
}

export type RecruitAlertListing = { count: number; confirmedCount: number; items: RecruitAlertRow[] }

export function listRecruitAlerts(): Promise<RecruitAlertListing> {
  return request('/api/admin/recruit-alerts')
}

export async function deleteRecruitAlert(id: number): Promise<void> {
  await requestNoContent(`/api/admin/recruit-alerts/${id}`, { method: 'DELETE' })
}

export function exportRecruitAlertsCsv(): Promise<Blob> {
  return requestBlob('/api/admin/recruit-alerts/export.csv')
}
