import { apiUrl, request, requestNoContent } from './apiClient'

// Event photo albums. Reading is open to visitors for public albums; the server decides per album.

export interface AlbumSummary {
  id: number
  title: string
  description: string | null
  activityId: number | null
  publicAlbum: boolean
  photoCount: number
  coverPhotoId: number | null
  createdAt: string
  /** Set for a group album, which only that group's members can see. */
  groupId: number | null
  groupName: string | null
  eventDate: string | null
}

export interface AlbumPhoto {
  id: number
  /** Null for visitors: guests see the photos but not who took them. */
  uploaderName: string | null
  uploaderProfileId?: string | null
  uploaderGeneration?: string | null
  createdAt: string
  width: number
  height: number
  mine: boolean
}

export interface AlbumDetail {
  album: AlbumSummary
  photos: AlbumPhoto[]
  canUpload: boolean
  canManage: boolean
  /** Remove other people's photos: the staff, or for a group album only the current group leader. */
  canModeratePhotos: boolean
  /** Pass as `before` for the next page; null on the last page. */
  nextCursor: number | null
}

export interface AlbumUploadResult {
  uploaded: AlbumPhoto[]
  rejected: { filename: string; message: string }[]
}

export const ALBUMS_KEY = ['albums']

export const photoUrl = (id: number, kind: 'thumb' | 'image') => apiUrl(`/api/albums/photos/${id}/${kind}`)

export async function listAlbums(activityId?: number, groupId?: number): Promise<AlbumSummary[]> {
  const data = await request(activityId ? `/api/albums?activityId=${activityId}` : groupId ? `/api/albums?groupId=${groupId}` : '/api/albums')
  return Array.isArray(data) ? data : []
}

export function getAlbum(id: number | string, before?: number): Promise<AlbumDetail> {
  return request(before ? `/api/albums/${id}?before=${before}` : `/api/albums/${id}`)
}

export function createAlbum(payload: { title?: string; description?: string; activityId?: number; publicAlbum?: boolean; groupId?: number; eventDate?: string }): Promise<AlbumSummary> {
  return request('/api/albums', { method: 'POST', body: JSON.stringify(payload) })
}

export function updateAlbum(id: number, payload: { title: string; description: string; publicAlbum: boolean; eventDate?: string }): Promise<AlbumSummary> {
  return request(`/api/albums/${id}`, { method: 'PATCH', body: JSON.stringify(payload) })
}

export function deleteAlbum(id: number): Promise<void> {
  return requestNoContent(`/api/albums/${id}`, { method: 'DELETE' })
}

export function uploadAlbumPhotos(id: number, files: File[]): Promise<AlbumUploadResult> {
  const body = new FormData()
  files.forEach((file) => body.append('files', file))
  return request(`/api/albums/${id}/photos`, { method: 'POST', body })
}

export function deleteAlbumPhoto(photoId: number): Promise<void> {
  return requestNoContent(`/api/albums/photos/${photoId}`, { method: 'DELETE' })
}
