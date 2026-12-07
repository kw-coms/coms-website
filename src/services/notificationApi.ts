import { request, requestNoContent } from './apiClient'

export async function listNotifications() {
  return request('/api/notifications')
}

export async function getNotificationSummary() {
  return request('/api/notifications/summary')
}

export async function markNotificationRead(id) {
  return request(`/api/notifications/${id}/read`, { method: 'PATCH' })
}

export async function markAllNotificationsRead() {
  return requestNoContent('/api/notifications/read-all', { method: 'PATCH' })
}

export async function getNotificationPreferences() {
  return request('/api/notifications/preferences')
}

export async function updateNotificationPreferences(preferences) {
  return request('/api/notifications/preferences', {
    method: 'PUT',
    body: JSON.stringify(preferences),
  })
}

// Email unsubscribe links carry a signed token, so these calls need no session.
export async function describeEmailUnsubscribe(token: string) {
  return request(`/api/notifications/email/unsubscribe?token=${encodeURIComponent(token)}`, { credentials: 'omit' })
}

export async function confirmEmailUnsubscribe(token: string) {
  return request(`/api/notifications/email/unsubscribe?token=${encodeURIComponent(token)}`, {
    method: 'POST',
    credentials: 'omit',
  })
}
