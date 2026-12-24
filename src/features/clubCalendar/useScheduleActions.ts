import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { confirmDialog } from '../../components/common/ConfirmDialog'
import {
  deleteClubActivity,
  deleteRecurringScheduleException,
  upsertRecurringScheduleException,
} from '../../services/clubActivityApi'
import { SCHEDULE_OCCURRENCES_QUERY_KEY } from '../../shared/homeUi'

/** What an officer can do to a schedule row: the same from the day panel and from the list. */
export function useScheduleActions({ scheduleItems, removeActivity }: { scheduleItems: any[]; removeActivity: (id: any) => void }) {
  const queryClient = useQueryClient()
  const composerRef = useRef<HTMLDivElement>(null)
  const [editingDateSchedule, setEditingDateSchedule] = useState<any>(null)
  const [calendarNotice, setCalendarNotice] = useState('')
  const [calendarActionError, setCalendarActionError] = useState('')
  const [exceptionEditor, setExceptionEditor] = useState<any>(null)
  const [exceptionSaving, setExceptionSaving] = useState(false)

  const clearDayMessages = () => {
    setCalendarNotice('')
    setCalendarActionError('')
    setExceptionEditor(null)
  }

  const refreshOccurrences = () => {
    queryClient.invalidateQueries({ queryKey: SCHEDULE_OCCURRENCES_QUERY_KEY })
  }

  const startDateEdit = (event) => {
    const activity = scheduleItems.find((item) => item.id === event.activityId)
    if (!activity) return
    setEditingDateSchedule(activity)
    // bring the form into view once it shows this schedule
    requestAnimationFrame(() => composerRef.current?.scrollIntoView({ block: 'nearest' }))
    setCalendarNotice('')
    setCalendarActionError('')
  }

  const deleteDateSchedule = async (event) => {
    if (!event.activityId) return
    if (!(await confirmDialog({ message: `'${event.title}' 날짜 일정을 삭제할까요?`, tone: 'danger' }))) return
    setCalendarNotice('')
    setCalendarActionError('')
    try {
      await deleteClubActivity(event.activityId)
      removeActivity(event.activityId)
      setEditingDateSchedule(null)
      setCalendarNotice('날짜 일정을 삭제했습니다.')
    } catch (err) {
      setCalendarActionError(err.message || '날짜 일정을 삭제하지 못했습니다.')
    }
  }

  const cancelRecurringOccurrence = async (event) => {
    setExceptionSaving(true)
    setCalendarNotice('')
    setCalendarActionError('')
    try {
      await upsertRecurringScheduleException(event.recurringScheduleId, event.date, {
        canceled: true,
        startTime: null,
        endTime: null,
      })
      refreshOccurrences()
      setCalendarNotice('이번 주 정기 일정을 취소 처리했습니다.')
    } catch (err) {
      setCalendarActionError(err.message || '정기 일정 예외를 저장하지 못했습니다.')
    } finally {
      setExceptionSaving(false)
    }
  }

  const clearRecurringException = async (event) => {
    setExceptionSaving(true)
    setCalendarNotice('')
    setCalendarActionError('')
    try {
      await deleteRecurringScheduleException(event.recurringScheduleId, event.date)
      refreshOccurrences()
      setExceptionEditor(null)
      setCalendarNotice('이번 주 예외를 해제했습니다.')
    } catch (err) {
      setCalendarActionError(err.message || '정기 일정 예외를 해제하지 못했습니다.')
    } finally {
      setExceptionSaving(false)
    }
  }

  const startExceptionEdit = (event) => {
    setExceptionEditor({
      eventId: event.id,
      startTime: event.startTime || '',
      endTime: event.endTime || '',
    })
    setCalendarNotice('')
    setCalendarActionError('')
  }

  const saveExceptionEdit = async (event) => {
    if (!exceptionEditor) return
    if (exceptionEditor.startTime && exceptionEditor.endTime && exceptionEditor.endTime < exceptionEditor.startTime) {
      setCalendarActionError('종료 시간은 시작 시간 이후여야 합니다.')
      return
    }
    setExceptionSaving(true)
    setCalendarNotice('')
    setCalendarActionError('')
    try {
      await upsertRecurringScheduleException(event.recurringScheduleId, event.date, {
        canceled: false,
        startTime: exceptionEditor.startTime || null,
        endTime: exceptionEditor.endTime || null,
      })
      refreshOccurrences()
      setExceptionEditor(null)
      setCalendarNotice('이번 주 정기 일정 시간을 변경했습니다.')
    } catch (err) {
      setCalendarActionError(err.message || '정기 일정 시간을 변경하지 못했습니다.')
    } finally {
      setExceptionSaving(false)
    }
  }

  return {
    composerRef,
    editingDateSchedule,
    setEditingDateSchedule,
    calendarNotice,
    calendarActionError,
    exceptionEditor,
    setExceptionEditor,
    exceptionSaving,
    clearDayMessages,
    startDateEdit,
    deleteDateSchedule,
    cancelRecurringOccurrence,
    clearRecurringException,
    startExceptionEdit,
    saveExceptionEdit,
  }
}

export type ScheduleActions = ReturnType<typeof useScheduleActions>
