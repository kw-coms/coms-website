import type { QueryClient } from '@tanstack/react-query'
import type { CSSProperties } from 'react'
import type { GroupCard, GroupMessage, GroupStatus, GroupView, RateRow } from '../../../services/studyGroupApi'
import { PROFILE_COLORS, profileColor } from '../../../utils/memberProfile.ts'

export const GROUPS_KEY = ['study-groups']
/** Where the back link of a group's page leads. */
export const STUDY_LIST = { to: '/study/groups', label: '스터디 모임' }
export const CLUB_LIST = { to: '/groups', label: '소모임' }
export const statusLabel = (status: GroupStatus) => ({ PROPOSED: '제안', RECRUITING: '모집 중', ACTIVE: '진행 중', ENDED: '종료' })[status]
export const levelLabels = { BEGINNER: '입문', INTERMEDIATE: '중급', ADVANCED: '심화' } as const
/** Said wherever someone opens a study or applies to one. */
export const NAMES_SHOWN = '참여하면 이름이 정회원에게 보여요.'
/** The leader, or a co-leader of a study: whoever runs it, officers aside. */
export const runsGroup = (group: GroupView) => group.leader || Boolean(group.coLeader)

// '2026 2학기' -> 2026.3, so terms stand in time order; a term without a year goes last.
const termOrder = (term: string) => Number(/\d{4}/.exec(term)?.[0] ?? 0) + (/여름/.test(term) ? 0.2 : /겨울/.test(term) ? 0.4 : /2\s*학기|-\s*2$/.test(term) ? 0.3 : 0.1)
/** The studies of each term, the latest term first. */
export function byTerm(groups: GroupCard[]): [string, GroupCard[]][] {
  const terms = new Map<string, GroupCard[]>()
  for (const group of groups) {
    const term = group.term?.trim() || '학기 미정'
    terms.set(term, [...terms.get(term) ?? [], group])
  }
  return [...terms].sort(([a], [b]) => termOrder(b) - termOrder(a))
}
export const groupCounts = (groups: GroupCard[]) => groups.reduce((counts, group) => ({ ...counts, [group.status]: counts[group.status] + 1 }), { PROPOSED: 0, RECRUITING: 0, ACTIVE: 0, ENDED: 0 } as Record<GroupStatus, number>)
export const interestBars = (values: Record<string, number>, total: number) => Object.entries(values).sort((a, b) => b[1] - a[1]).map(([key, count]) => ({ key, count, width: total ? Math.round(count / total * 100) : 0 }))
export const attendancePercent = (row: Pick<RateRow, 'attended' | 'eligible'>) => row.eligible ? Math.round(row.attended / row.eligible * 100) : 0

const tombstone = (item: GroupMessage): GroupMessage => ({ ...item, deleted: true, body: null, authorName: null, authorProfileId: null, authorGeneration: null })

/**
 * Merges a server page into the latest cache by id. Every deletion seen is remembered by id in `tombs`, even for a
 * message not in the cache (an older history page may still be in flight), and a remembered deletion always wins over
 * text that arrives later. A history page keeps its tombstones as rows; a poll tombstone for a message this client
 * holds nothing of is only remembered, so it adds no hole to the history.
 */
export function mergeMessages(previous: GroupMessage[], incoming: GroupMessage[], tombs: Set<number>, fromHistory: boolean): GroupMessage[] {
  const byId = new Map(previous.map(item => [item.id, item]))
  for (const item of incoming) {
    if (item.deleted) tombs.add(item.id)
    const known = byId.get(item.id)
    if (item.deleted) {
      if (known || fromHistory) byId.set(item.id, tombstone(item))
    } else if (tombs.has(item.id)) {
      byId.set(item.id, tombstone(item))
    } else if (!known?.deleted) {
      byId.set(item.id, item)
    }
  }
  return [...byId.values()].sort((a, b) => a.id - b.id)
}

/** Leaving (or being refused) drops what the group's private screens had cached, so none of it can be drawn again. */
export function clearPrivateGroupQueries(client: QueryClient, groupId: number) {
  const priv = ['events', 'polls', 'chat', 'notices', 'sessions', 'session', 'materials', 'members', 'albums', 'homework']
  client.removeQueries({ predicate: query => query.queryKey[0] === 'study' && query.queryKey[1] === groupId && (query.queryKey.length === 3 || priv.includes(String(query.queryKey[3]))) })
  // Album pages opened from this group's 사진첩 tab are cached under ['albums', id].
  client.removeQueries({ predicate: query => query.queryKey[0] === 'albums' && (query.state.data as { pages?: { album?: { groupId?: number | null } }[] } | undefined)?.pages?.[0]?.album?.groupId === groupId })
  // The group's 403호 bookings are listed in the 일정 tab.
  client.removeQueries({ queryKey: ['booking', 'room', 'group', groupId] })
  // A poll opened on its own page (/meet/:id) is cached apart from the group.
  client.removeQueries({ queryKey: ['meeting-polls', 'detail'] })
}

export type Look = Pick<GroupCard, 'id' | 'name' | 'color' | 'picture'>
/** The chosen colour, else one that follows from the id, so a list is not all one colour. */
export const colorToken = (group: Look) => group.color ?? Object.keys(PROFILE_COLORS)[group.id % Object.keys(PROFILE_COLORS).length]
export const whoStyle = (group: Look) => ({ '--who': profileColor(colorToken(group)) }) as CSSProperties
