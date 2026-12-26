import type { GroupEvent, GroupView, StudySession } from '../../../services/studyGroupApi'
import { isHttpsUrl } from '../../../utils/memberProfile'

export const todayKst = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' })
/** Server times carry no zone and mean Korea time. */
export const nowKst = () => new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' }).replace(' ', 'T')

const days = ['일', '월', '화', '수', '목', '금', '토']
/** '2026-12-29' -> '12월 29일 (화)' */
export const dayText = (date: string) => `${Number(date.slice(5, 7))}월 ${Number(date.slice(8, 10))}일 (${days[new Date(`${date.slice(0, 10)}T00:00:00Z`).getUTCDay()]})`

/** Addresses typed by members become links only when they are https. */
export const isHttps = (url: string) => /^https:/i.test(url) && isHttpsUrl(url)

/** A list the server did not send (or an answer that is not one) is an empty list. */
export const listOf = <T>(value: T[] | null | undefined): T[] => Array.isArray(value) ? value : []

/** Said beside every file field. Only the files of rounds are ever opened to the whole club. */
export const fileReaders = (group: GroupView, inRound: boolean) => inRound && group.materialsOpen ? '정회원 모두가 볼 수 있어요. 올린 사람 이름도 보여요.' : '스터디 멤버와 운영진만 볼 수 있어요.'

export const newestFirst = (rounds: StudySession[]) => [...rounds].sort((a, b) => b.date.localeCompare(a.date) || b.roundNo - a.roundNo)

/** A meeting with a start time is over two hours later; a round without one lasts to the end of its day. */
const endsAt = (date: string, time?: string | null) => time
  ? new Date(Date.parse(`${date}T${time.slice(0, 5)}:00Z`) + 2 * 3600_000).toISOString().slice(0, 19)
  : `${date}T23:59:59`

/**
 * The nearest meeting that is not over, out of the leader's rounds and the confirmed meetings. A meeting is a round's
 * only when it names that round, or names none and has the same day and time. A round with attendance open comes first.
 */
export function nextMeeting(rounds: StudySession[], events: GroupEvent[], now: string): { round?: StudySession; event?: GroupEvent } | null {
  const tied = (round: StudySession, event: GroupEvent) => event.studySessionId != null ? event.studySessionId === round.id
    : event.startsAt.slice(0, 10) === round.date && event.startsAt.slice(11, 16) === round.startTime?.slice(0, 5)
  const open = rounds.find(round => round.attendanceOpen)
  if (open) return { round: open, event: events.find(event => tied(open, event)) }
  const items = [
    ...rounds.map(round => ({ round, event: events.find(event => tied(round, event)) })).map(({ round, event }) => ({ round, event,
      at: `${round.date}T${round.startTime?.slice(0, 5) || event?.startsAt.slice(11, 16) || '23:59'}`, end: endsAt(round.date, round.startTime || event?.startsAt.slice(11, 16)) })),
    ...events.filter(event => !rounds.some(round => tied(round, event))).map(event => ({ round: undefined, event,
      at: event.startsAt.slice(0, 16), end: endsAt(event.startsAt.slice(0, 10), event.startsAt.slice(11, 16)) })),
  ]
  const next = items.filter(item => item.end >= now).sort((a, b) => a.at.localeCompare(b.at))[0]
  return next ? { round: next.round, event: next.event } : null
}

/** Homework not yet done, nearest due date first; without a due date it goes last. */
export const openHomework = (rounds: StudySession[]) => rounds.filter(round => round.homework && !round.myHomework)
  .sort((a, b) => (a.homeworkDueAt ?? '9999').localeCompare(b.homeworkDueAt ?? '9999'))

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
