import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getStudyCourseProgress, type CourseProgress } from '../../../services/studyCourseProgressApi'

export function studyProgressKey(studentId: string) {
  return ['study-course-progress', studentId] as const
}

export function useCourseProgress(studentId: string, courseId: string) {
  return useQuery({
    queryKey: [...studyProgressKey(studentId), courseId],
    queryFn: () => getStudyCourseProgress(courseId),
    enabled: Boolean(studentId),
  })
}

export function useSaveCourseProgress(studentId: string) {
  const client = useQueryClient()
  return (progress: CourseProgress) => {
    const key = studyProgressKey(studentId)
    const detailKey = [...key, progress.courseId]
    void client.cancelQueries({ queryKey: detailKey, exact: true })
    client.setQueryData<CourseProgress>(detailKey, (previous) => ({
      ...progress,
      // Practice passes are additive. Concurrent successful responses can arrive out of order.
      practices: [...new Set([...(previous?.practices ?? []), ...progress.practices])],
    }))
    void client.invalidateQueries({ queryKey: key, exact: true })
  }
}
