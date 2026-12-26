// Per-route document titles. Every route used to share index.html's single <title>, so
// browser tabs, history entries and bookmarks were indistinguishable and a screen reader
// had nothing to announce on navigation.

import { findStudy } from '../pages/study/studies.ts'

export const SITE_NAME = "KW COM's"
export const SITE_TITLE = "KW COM's — 광운대학교 컴퓨터 학술동아리"
export const NOT_FOUND_LABEL = '페이지를 찾을 수 없음'

const MAX_DETAIL_LENGTH = 60

// First match wins, so more specific paths come before their section prefix.
const ROUTE_LABELS: Array<[pattern: RegExp, label: string | ((...groups: string[]) => string | null)]> = [
  [/^\/about$/, '동아리 소개'],
  [/^\/contact$/, '협업 제안'],
  [/^\/activities$/, '활동'],
  [/^\/activity-log$/, '활동 기록'],
  [/^\/activity-events(\/[^/]+)?$/, '회지·인기투표'],
  [/^\/monthly-calendar$/, '월별 일정'],
  [/^\/weekly$/, '이번 주 소식'],
  [/^\/meet(\/[^/]+)?$/, '일정 조율'],
  [/^\/attendance$/, '출석 체크'],
  [/^\/room\/check-in$/, '지금 403호'],
  [/^\/room\/qr$/, '403호 체크인 QR'],
  [/^\/booking$/, '예약·대여'],
  [/^\/gatherings(\/[^/]+)?$/, '모임 신청'],
  [/^\/albums(\/[^/]+)?$/, '사진첩'],
  [/^\/records$/, '수상 기록'],
  [/^\/cohorts(\/[^/]+)?$/, '기수 아카이브'],
  [/^\/projects$/, '프로젝트'],
  [/^\/study$/, '스터디 자료'],
  [/^\/study\/groups(?:\/[^/]+)?$/, '스터디 모임'],
  [/^\/groups(?:\/[^/]+)?$/, '소모임'],
  [/^\/study\/certifications(?:\/[a-z0-9-]+)?$/, '자격증 스터디'],
  [/^\/study\/ctf(?:\/[a-z0-9-]+(?:\/(?:solvers|reviews|lab))?)?$/, 'CTF 문제실'],
  [/^\/study\/algorithms$/, '알고리즘 문제'],
  [/^\/study\/algorithms\/settings$/, '코딩 설정'],
  [/^\/study\/algorithms\/battles$/, '친선 배틀'],
  [/^\/study\/algorithms\/tournaments(?:\/[^/]+)?$/, '알고리즘 대회'],
  [/^\/study\/algorithms\/problem-sets$/, '문제집'],
  [/^\/study\/algorithms\/authoring$/, '문제 출제'],
  [/^\/study\/algorithms\/external$/, '외부 알고리즘 문제'],
  [/^\/study\/algorithms\/status$/, '내 제출 현황'],
  [/^\/study\/algorithms\/([1-9]\d*)(?:\/(?:submit|status|solvers|reviews|help))?$/, (number) => `문제 ${number}번`],
  [/^\/opportunities$/, '외부 일정'],
  [/^\/study\/units\/([^/]+)$/, (id) => { const study = findStudy(id); return study ? `${study.title} Unit` : '학습 Unit' }],
  [/^\/study\/paths\/[a-z0-9-]+$/, '학습 Path'],
  [/^\/study\/([^/]+)\/practice(?:\/[^/]+)?$/, (id) => { const study = findStudy(id); return study ? `${study.title} 실습 문제` : null }],
  [/^\/study\/([^/]+)$/, (id) => findStudy(id)?.title ?? null],
  [/^\/apps$/, '작품'],
  [/^\/forms(?:\/[^/]+)?$/, '신청·수요조사'],
  [/^\/officers$/, '역대 회장단'],
  [/^\/team-projects(\/[^/]+)?$/, '팀 프로젝트'],
  [/^\/hackathon$/, '해커톤'],
  [/^\/hackathon\/[1-9]\d*$/, '해커톤 평가'],
  [/^\/apps\/[^/]+$/, '작품'],
  [/^\/draw$/, '조 편성·뽑기'],
  [/^\/sponsors$/, '후원'],
  [/^\/privacy$/, '개인정보처리방침'],
  [/^\/updates$/, '업데이트 소식'],
  [/^\/notifications\/unsubscribe$/, '이메일 알림 끄기'],
  [/^\/notices(\/[^/]+)?$/, '공지'],
  [/^\/resources(\/[^/]+)?$/, '자료실'],
  [/^\/community\/bookmarks$/, '내 스크랩'],
  [/^\/community\/members\/[^/]+$/, '회원 프로필'],
  [/^\/members$/, '멤버 소개'],
  [/^\/channels$/, '동아리 채널'],
  [/^\/members\/[^/]+$/, '회원 프로필'],
  [/^\/rewards$/, '보상'],
  [/^\/community(\/[^/]+)?$/, '커뮤니티'],
  [/^\/login$/, '로그인'],
  [/^\/signup$/, '회원가입'],
  [/^\/admin$/, '운영 패널'],
  [/^\/settings$/, '계정 설정'],
  [/^\/dues$/, '회비 현황'],
  [/^\/recruit$/, '지원하기'],
  [/^\/recruit-notice$/, '모집 공지'],
  [/^\/recruit\/alerts\/confirm$/, '모집 알림 확인'],
  [/^\/recruit\/alerts\/unsubscribe$/, '모집 알림 끄기'],
]

function normalizePath(pathname: string) {
  const trimmed = (pathname || '/').replace(/\/+$/, '')
  return trimmed === '' ? '/' : trimmed
}

/** Section label for a path: '' for the home page, null when no route matches. */
export function routeLabel(pathname: string): string | null {
  const path = normalizePath(pathname)
  if (path === '/') return ''
  for (const [pattern, label] of ROUTE_LABELS) {
    const m = pattern.exec(path)
    if (m) return typeof label === 'function' ? label(...m.slice(1)) : label
  }
  return null
}

function clampDetail(detail: string) {
  const collapsed = detail.replace(/\s+/g, ' ').trim()
  return collapsed.length > MAX_DETAIL_LENGTH ? `${collapsed.slice(0, MAX_DETAIL_LENGTH - 1)}…` : collapsed
}

/**
 * Title for the browser tab. `detail` is the opened item's own title (a notice, a post,
 * an archive entry) and is shown ahead of the section label.
 */
export function documentTitleFor(pathname: string, detail?: string | null): string {
  const label = routeLabel(pathname)
  if (label === '') return SITE_TITLE
  const parts = [label ?? NOT_FOUND_LABEL, SITE_NAME]
  const detailParts = (detail || '').replace(/\s+/g, ' ').trim().split(/\s*\|\s*/)
  // Detail hooks may pass the section label or an already formatted tab title.
  while (detailParts.length && [label, SITE_NAME].includes(detailParts.at(-1))) detailParts.pop()
  const cleanDetail = clampDetail(detailParts.join(' | '))
  if (label !== null && cleanDetail) parts.unshift(cleanDetail)
  return parts.join(' | ')
}
