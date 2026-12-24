import { createAlbum, listAlbums, uploadAlbumPhotos } from '../../services/albumApi'
import { uploadClubActivityFile } from '../../services/clubActivityApi'
import { normalizeRichTextForSubmit } from '../../shared/homeUi'
import { eventDatePatch, selectedTerm, type TimelineFields } from './activityTimelineForm'

export type ActivityCategoryOption = { key: string; name: string }
export type ActivityDraft = TimelineFields & { title: string; description: string; category: string }
export type ActivityRecord = {
  id: number
  kind?: string
  category?: string
  title?: string
  description?: string | null
  eventDate?: string | null
  endDate?: string | null
  startTime?: string | null
  endTime?: string | null
  timelineStatus?: string | null
  resolvedStatus?: string | null
  showOnTimeline?: boolean
  timelineTerm?: string | null
  dateLabel?: string | null
  imageInfos?: { id: number; url: string; originalName?: string }[]
  fileInfos?: { id: number; url: string; originalName?: string }[]
}

/** With a day on it, the server works out the status and the term; what was typed for "no day yet" goes. */
const DATED = { dateUndecided: false, timelineStatus: '', timelineTerm: '', dateLabel: '' }

/** `recording`: a planned activity is being written up, so it opens asking for the day it was held. */
export function draftFor(item: ActivityRecord | null, recording = false): ActivityDraft {
  return {
    title: item?.title || '',
    description: item?.description || '',
    category: item?.category || '',
    eventDate: item?.eventDate || '',
    // Only when it spans days: a one-day entry leaves this blank, so moving the date never ends before it starts.
    endDate: item?.endDate && item.endDate !== item.eventDate ? item.endDate : '',
    startTime: item?.startTime || '',
    endTime: item?.endTime || '',
    showOnTimeline: item ? Boolean(item.showOnTimeline) : true,
    dateUndecided: Boolean(item) && !item?.eventDate,
    timelineStatus: item?.timelineStatus || '',
    timelineTerm: item?.timelineTerm || '',
    dateLabel: item?.dateLabel || '',
    ...(recording ? DATED : {}),
  }
}

/** Typing a day settles an undecided date. An entry that already had one keeps its own status and wording. */
export function datePatch(draft: ActivityDraft, eventDate: string): Partial<ActivityDraft> {
  if (draft.dateUndecided && eventDate) return { ...DATED, eventDate }
  return eventDatePatch(eventDate, draft.timelineTerm)
}

export function undecidedPatch(undecided: boolean): Partial<ActivityDraft> {
  return undecided ? { dateUndecided: true, eventDate: '', endDate: '', startTime: '', endTime: '' } : DATED
}

/** A category named in the title ("2학기 MT" is MT), else 행사: most entries are events. */
export function guessCategory(title: string, categories: ActivityCategoryOption[]): string {
  const text = title.toLowerCase()
  const named = categories
    .filter((category) => category.key !== 'GENERAL' && text.includes(category.name.toLowerCase()))
    .sort((a, b) => b.name.length - a.name.length)[0]
  return (named ?? categories.find((category) => category.key === 'EVENT') ?? categories[0])?.key ?? ''
}

/** The chosen category while it still exists (or is the one already saved); otherwise the guess. */
export function pickCategory(draft: ActivityDraft, categories: ActivityCategoryOption[], saved: ActivityRecord | null = null): string {
  const chosen = draft.category
  if (chosen && (chosen === saved?.category || categories.some((category) => category.key === chosen))) return chosen
  return guessCategory(draft.title, categories)
}

export function draftProblem(draft: ActivityDraft): string {
  if (!draft.title.trim()) return '제목을 적어 주세요.'
  if (!draft.dateUndecided && !draft.eventDate) return '날짜를 고르거나 "아직 미정"을 눌러 주세요.'
  if (draft.endDate && draft.endDate < draft.eventDate) return '종료일은 활동 날짜와 같거나 이후여야 해요.'
  const oneDay = !draft.endDate || draft.endDate === draft.eventDate
  if (oneDay && draft.startTime && draft.endTime && draft.endTime < draft.startTime) return '끝나는 시각은 시작 시각 이후여야 해요.'
  return ''
}

/** `saved`: the activity being changed, none for a new one. */
export function activityPayload(draft: ActivityDraft, categories: ActivityCategoryOption[], saved: ActivityRecord | null = null) {
  const undated = draft.dateUndecided
  const kind = saved?.kind ?? 'ACTIVITY'
  // Left out when nobody touched it: older entries are plain text, and turning one into HTML can push it past the length limit.
  // Compared as it would be sent: the editor rewrites plain text as HTML as soon as it has been tapped.
  const asSent = (text: string) => (kind === 'SCHEDULE' ? text.trim() : normalizeRichTextForSubmit(text))
  const description = asSent(draft.description)
  const sameText = saved !== null && description === asSent(saved.description || '')
  return {
    kind,
    category: pickCategory(draft, categories, saved),
    title: draft.title.trim(),
    // The calendar prints a schedule's description as it is, so that kind stays plain text.
    description: sameText ? undefined : description,
    eventDate: undated ? undefined : draft.eventDate,
    // Always sent with a date: a PATCH that carries only eventDate makes a multi-day entry one day long.
    endDate: undated ? undefined : draft.endDate || draft.eventDate,
    startTime: draft.startTime,
    endTime: draft.endTime,
    dateUndecided: undated,
    showOnTimeline: draft.showOnTimeline,
    timelineStatus: draft.timelineStatus,
    timelineTerm: selectedTerm(draft),
    dateLabel: draft.dateLabel.trim(),
  }
}

const reason = (error: unknown) => (error as Error)?.message || '연결을 확인해 주세요.'

async function albumFor(activityId: number) {
  const [album] = await listAlbums(activityId)
  return (album ?? await createAlbum({ activityId })).id
}

/**
 * Photos go into the activity's album, attachments onto the activity. Never throws: the activity is
 * already saved by now, so whatever did not go up comes back to be sent again.
 */
export async function sendAttachments(activityId: number, photos: File[], files: File[], onPhoto: (sent: number) => void = () => {}) {
  const problems: string[] = []
  let photosLeft: File[] = []
  const filesLeft: File[] = []

  if (photos.length > 0) {
    let waiting = photos
    try {
      const albumId = await albumFor(activityId)
      // Last photo first: an album lists the newest first and takes it as its cover, so the photo picked
      // first ends up as the cover. One per request, because the answer names a refused photo only by file
      // name and a phone calls every photo "image.jpg".
      while (waiting.length > 0) {
        const photo = waiting[waiting.length - 1]
        const { rejected } = await uploadAlbumPhotos(albumId, [photo])
        waiting = waiting.slice(0, -1)
        if (rejected.length > 0) {
          problems.push(`${photo.name}: ${rejected[0].message}`)
          photosLeft = [photo, ...photosLeft]
        }
        onPhoto(photos.length - waiting.length)
      }
    } catch (error) {
      problems.push(`사진 ${waiting.length}장을 올리지 못했어요. ${reason(error)}`)
      photosLeft = [...waiting, ...photosLeft]
    }
  }

  for (const file of files) {
    try {
      await uploadClubActivityFile(activityId, file)
    } catch (error) {
      problems.push(`${file.name}: ${reason(error)}`)
      filesLeft.push(file)
    }
  }
  return { problems, photosLeft, filesLeft }
}
