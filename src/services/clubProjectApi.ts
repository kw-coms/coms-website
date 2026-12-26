import { lighterPhoto } from '../features/albums/photoFiles'
import { request, requestNoContent } from './apiClient'

// ─── Public read ─────────────────────────────────────────────────────────────

export async function listClubProjects() {
  return request('/api/club-projects')
}

export async function getClubProject(id) {
  return request(`/api/club-projects/${id}`)
}

export async function setClubProjectLike(id, liked: boolean) {
  return request(`/api/club-projects/${id}/like`, {
    method: 'PUT', body: JSON.stringify({ liked }),
  })
}

export async function listClubProjectComments(id) {
  return request(`/api/club-projects/${id}/comments`)
}

export async function createClubProjectComment(id, body: { content: string; parentCommentId?: number | null }) {
  return request(`/api/club-projects/${id}/comments`, {
    method: 'POST', body: JSON.stringify(body),
  })
}

export async function updateClubProjectComment(id, commentId, body: { content: string }) {
  return request(`/api/club-projects/${id}/comments/${commentId}`, {
    method: 'PATCH', body: JSON.stringify(body),
  })
}

export async function deleteClubProjectComment(id, commentId) {
  return requestNoContent(`/api/club-projects/${id}/comments/${commentId}`, { method: 'DELETE' })
}

export async function listClubProjectCategories() {
  return request('/api/club-projects/categories')
}

// Whether each entry's link answered when the server last looked (every ten minutes). Empty
// right after a server start, and on a server that does not run the check.
export async function listClubProjectLinkStatuses() {
  const data = await request('/api/club-projects/link-status')
  return Array.isArray(data) ? data : []
}

// ─── Admin project CRUD ──────────────────────────────────────────────────────

function projectFormData({ category, title, description, eyebrow, madeBy, linkUrl, displayUrl, position }) {
  const form = new FormData()
  if (category != null) form.append('category', category)
  if (title != null) form.append('title', title)
  if (description != null) form.append('description', description)
  if (eyebrow != null) form.append('eyebrow', eyebrow)
  if (madeBy != null) form.append('madeBy', madeBy)
  if (linkUrl != null) form.append('linkUrl', linkUrl)
  if (displayUrl != null) form.append('displayUrl', displayUrl)
  if (position != null) form.append('position', String(position))
  return form
}

export async function createClubProject(fields) {
  return request('/api/club-projects', {
    method: 'POST',
    body: projectFormData(fields),
  })
}

export async function updateClubProject(id, fields) {
  return request(`/api/club-projects/${id}`, {
    method: 'PATCH',
    body: projectFormData(fields),
  })
}

export async function reviewClubProject(id, status: 'PENDING' | 'APPROVED' | 'REJECTED', version: number) {
  return request(`/api/club-projects/${id}/review?status=${status}&version=${version}`, { method: 'PATCH' })
}

export async function deleteClubProject(id) {
  return requestNoContent(`/api/club-projects/${id}`, {
    method: 'DELETE',
  })
}

// ─── Admin distributable files (apk/zip) ─────────────────────────────────────

export async function uploadClubProjectFile(id, file) {
  const form = new FormData()
  form.append('file', file)
  return request(`/api/club-projects/${id}/files`, {
    method: 'POST',
    body: form,
  })
}

export async function deleteClubProjectFile(id, fileId) {
  return requestNoContent(`/api/club-projects/${id}/files/${fileId}`, {
    method: 'DELETE',
  })
}

export async function uploadClubProjectImages(id, images) {
  const form = new FormData()
  // The home and the works page show many at once, so a phone photo is not kept at its full size.
  for (const image of images) form.append('images', await lighterPhoto(image, 1600))
  return request(`/api/club-projects/${id}/images`, { method: 'POST', body: form })
}

export async function deleteClubProjectImage(id, imageId) {
  return requestNoContent(`/api/club-projects/${id}/images/${imageId}`, { method: 'DELETE' })
}

// ─── Admin-managed categories (CRUD) ─────────────────────────────────────────

export async function createClubProjectCategory({ key, name, position }: {
  key?: string
  name: string
  position?: number
}) {
  return request('/api/admin/club-project-categories', {
    method: 'POST',
    body: JSON.stringify({ key, name, position }),
  })
}

export async function updateClubProjectCategory(id, { name, position }: {
  name?: string
  position?: number
}) {
  return request(`/api/admin/club-project-categories/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ name, position }),
  })
}

export async function deleteClubProjectCategory(id) {
  return requestNoContent(`/api/admin/club-project-categories/${id}`, {
    method: 'DELETE',
  })
}
