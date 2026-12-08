export type ZoneId = 'board' | 'circuit' | 'study' | 'project' | 'events' | 'door' | 'problem'
type Pt3 = [number, number, number]

export type ZoneGeometry = { id: ZoneId; n: string; name: string; anchor: Pt3; lab: { x: number; y: number; side: 'r' | 'l' | 't' } }

// anchor = where the number marker sits; lab = label box origin on the 1200x660 sheet.
export const ZONES: ZoneGeometry[] = [
  { id: 'board', n: '01', name: '게시판 벽', anchor: [0, 3.2, 1.6], lab: { x: 24, y: 226, side: 'r' } },
  { id: 'circuit', n: '02', name: '회로 실습대', anchor: [2, 5.5, 0.9], lab: { x: 24, y: 354, side: 'r' } },
  { id: 'study', n: '03', name: '스터디 테이블', anchor: [5.1, 3.15, 0.75], lab: { x: 24, y: 482, side: 'r' } },
  { id: 'project', n: '04', name: '프로젝트 작업대', anchor: [4.5, 0, 1.7], lab: { x: 574, y: 28, side: 't' } },
  { id: 'events', n: '05', name: '행사 달력', anchor: [7.75, 0, 1.5], lab: { x: 912, y: 140, side: 'l' } },
  { id: 'door', n: '06', name: '출입문 · 모집', anchor: [9.45, 0, 1.0], lab: { x: 912, y: 250, side: 'l' } },
  { id: 'problem', n: '07', name: '문제 풀이석', anchor: [8.4, 4.9, 0.75], lab: { x: 912, y: 376, side: 'l' } },
]


export const ROUTES: Record<ZoneId, string> = {
  board: '/notices',
  circuit: '/lab/',
  study: '/study',
  project: '/projects',
  events: '/activities',
  door: '/recruit-notice',
  problem: '/study/algorithms',
}

// Recruiting is for visitors only: a member's door opens onto the member tools instead.
export const MEMBER_ROUTES: Record<ZoneId, string> = { ...ROUTES, door: '/booking' }
export const routesFor = (member: boolean) => (member ? MEMBER_ROUTES : ROUTES)
// The door's name follows the same split, so no reader shows "모집" to a member.
export const zoneName = (zone: ZoneGeometry, member: boolean) => (member && zone.id === 'door' ? '출입문 · 도구' : zone.name)
