import { request, requestBlob } from './apiClient'

const base = '/api/admin/club-appendix'

export const getClubBylaws = (): Promise<{ text: string }> => request(`${base}/bylaws`)
export const saveClubBylaws = (text: string): Promise<{ text: string }> => request(`${base}/bylaws`, { method: 'PUT', body: JSON.stringify({ text }) })
export const downloadClubAppendix = (): Promise<Blob> => requestBlob(base)
