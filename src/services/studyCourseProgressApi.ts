import { request } from './apiClient'

export type StudyCourseProgress = {
  courseId: string
  chapters: string[]
  practices: string[]
}

export type CourseProgress = StudyCourseProgress

export type StudyGroupCourseProgress = {
  studentId: string
  name: string
  chaptersDone: number
  practicesDone: number
  generation?: string | null
}

const coursePath = (courseId: string) => `/api/study-progress/${encodeURIComponent(courseId)}`

export const listStudyCourseProgress = (): Promise<StudyCourseProgress[]> => request('/api/study-progress')
export const getStudyCourseProgress = (courseId: string): Promise<StudyCourseProgress> => request(coursePath(courseId))
export const setStudyChapterCompletion = (courseId: string, chapterId: string, completed: boolean): Promise<StudyCourseProgress> =>
  request(`${coursePath(courseId)}/chapters/${encodeURIComponent(chapterId)}`, { method: 'PUT', body: JSON.stringify({ completed }) })
export const completeStudyPractice = (courseId: string, exerciseId: string): Promise<StudyCourseProgress> =>
  request(`${coursePath(courseId)}/practices/${encodeURIComponent(exerciseId)}`, { method: 'PUT', body: JSON.stringify({ completed: true }) })
export const mergeStudyCourseProgress = (courseId: string, chapters: string[], practices: string[] = []): Promise<StudyCourseProgress> =>
  request(`${coursePath(courseId)}/merge`, { method: 'PUT', body: JSON.stringify({ chapters, practices }) })
export const getStudyGroupCourseProgress = (groupId: number, courseId: string): Promise<StudyGroupCourseProgress[]> =>
  request(`/api/study-groups/${groupId}/course-progress?courseId=${encodeURIComponent(courseId)}`)
