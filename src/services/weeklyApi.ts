import { request } from './apiClient'

export type WeeklyItem = { title: string; when: string | null; detail: string | null; path: string | null }
export type WeeklySection = { key: string; title: string; items: WeeklyItem[] }
export type WeeklyDigest = { weekStart: string; weekEnd: string; sections: WeeklySection[] }

export async function getWeeklyDigest(): Promise<WeeklyDigest> {
  return request('/api/weekly')
}
