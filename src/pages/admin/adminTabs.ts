// The operator panel's tabs and the headings they sit under. The tabs used through the whole year come first. `overview` has no heading:
// it is the landing page. Who may see a tab is decided in roleAccess (adminTabsForRole).

export type AdminGroupId = 'often' | 'people' | 'content' | 'site' | 'system'

export const ADMIN_GROUPS: { id: AdminGroupId; label: string }[] = [
  { id: 'often', label: '자주 쓰는 메뉴' },
  { id: 'people', label: '사람' },
  { id: 'content', label: '콘텐츠' },
  { id: 'site', label: '사이트' },
  { id: 'system', label: '시스템' },
]

export const ADMIN_TABS: { id: string; label: string; group: AdminGroupId | null }[] = [
  { id: 'overview', label: '운영 요약', group: null },
  { id: 'members', label: '회원 관리', group: 'often' },
  { id: 'roster', label: '명부 인증', group: 'people' },
  { id: 'permissions', label: '권한 관리', group: 'people' },
  { id: 'ban', label: '차단 관리', group: 'people' },
  { id: 'recruit', label: '모집 관리', group: 'often' },
  { id: 'dues', label: '회비 현황', group: 'people' },
  { id: 'activities', label: '활동 관리', group: 'often' },
  { id: 'external-opportunities', label: '외부 일정', group: 'content' },
  { id: 'club-records', label: '수상·기수', group: 'content' },
  { id: 'community', label: '커뮤니티 관리', group: 'often' },
  { id: 'deleted-posts', label: '삭제 보관함', group: 'content' },
  { id: 'files', label: '파일 관리', group: 'content' },
  { id: 'projects', label: '작품 관리', group: 'content' },
  { id: 'club-forms', label: '신청·수요조사', group: 'often' },
  { id: 'rewards', label: '보상 관리', group: 'content' },
  { id: 'hackathon', label: '해커톤 평가', group: 'content' },
  { id: 'team-projects', label: '팀 프로젝트', group: 'content' },
  { id: 'club-officers', label: '역대 회장단', group: 'content' },
  { id: 'club-appendix', label: '회지 부록', group: 'content' },
  { id: 'sponsors', label: '후원자', group: 'content' },
  { id: 'site-settings', label: '사이트 문구', group: 'site' },
  { id: 'fonts', label: '폰트 관리', group: 'site' },
  { id: 'screen-check', label: '수동 점검', group: 'site' },
  { id: 'analytics', label: '분석', group: 'system' },
  { id: 'logs', label: '로그', group: 'system' },
  { id: 'login-audit', label: '로그인 기록', group: 'system' },
]

/** The groups that still have a tab after permissions, each with its visible tabs. */
export function groupVisibleTabs<T extends { id: string; group: AdminGroupId | null }>(visibleTabs: T[]) {
  return ADMIN_GROUPS
    .map((group) => ({ ...group, tabs: visibleTabs.filter((tab) => tab.group === group.id) }))
    .filter((group) => group.tabs.length > 0)
}
