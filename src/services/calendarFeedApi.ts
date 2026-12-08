import { request, requestNoContent } from './apiClient'

export const PUBLIC_FEED_PATH = '/api/calendar/public.ics'

export async function getCalendarFeedStatus(): Promise<{ active: boolean }> {
  return request('/api/calendar/feed')
}

/** Creates a new personal address (replacing the old one). The token is returned only here. */
export async function rotateCalendarFeed(): Promise<{ token: string }> {
  return request('/api/calendar/feed', { method: 'POST' })
}

export async function revokeCalendarFeed() {
  return requestNoContent('/api/calendar/feed', { method: 'DELETE' })
}
