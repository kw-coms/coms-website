import { request } from '../../services/apiClient'
import { studyOutline } from './studyOutline'

/** The lesson body is delivered by the authenticated backend after the member signs in. */
export async function loadStudyHtml(id: string): Promise<string> {
  const response = await request(`/api/study-lessons/${encodeURIComponent(id)}`) as { html: string }
  return response.html
}

/** Chapter titles remain public so visitors can see what each course teaches. */
export async function loadStudyChapters(id: string): Promise<string[]> {
  return (studyOutline[id] ?? []).map((chapter) => chapter.title)
}
