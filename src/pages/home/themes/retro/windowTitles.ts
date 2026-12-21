// Title bar text of the retro desktop for each page (read through the --rs-page-title custom property, see theme-retro-pages.css).
// The first matching prefix wins; a page not listed here keeps the generic title.
const TITLES: [string, string][] = [
  ['/notices', '공지사항 - 메모장'],
  ['/resources', '자료실 - 탐색기'],
  ['/apps', '프로그램 관리자 - 부원 앱'],
  ['/study/algorithms/status', '채점 현황 - 작업 관리자'],
  ['/study/algorithms/settings', '채점 설정 - 제어판'],
  ['/study/algorithms', '알고리즘 문제 - 탐색기'],
  ['/study/ctf', 'CTF 문제실 - 탐색기'],
  ['/study', '스터디 - 도움말'],
  ['/login', '로그인'],
  ['/signup', '회원가입 - 설치 마법사'],
  ['/recruit', '지원하기 - 설치 마법사'],
  ['/recruit-notice', '모집 공지 - 메모장'],
  ['/notifications/unsubscribe', '알림 해제 - 메모장'],
  ['/projects', '프로젝트 - 탐색기'],
  ['/team-projects', '팀 프로젝트 - 탐색기'],
  ['/opportunities', '외부 일정 - 달력'],
  ['/cohorts', '기수 아카이브 - 탐색기'],
  ['/privacy', '개인정보처리방침 - 메모장'],
  ['/officers', '역대 회장단 - 메모장'],
  ['/contact', '협업 제안 - 편지 쓰기'],
  ['/activity', '활동 - 탐색기'],
  ['/albums', '사진첩 - 그림 보기'],
  ['/records', '수상 기록 - 탐색기'],
  ['/sponsors', '후원 - 메모장'],
  ['/about', '소개 - 메모장'],
  ['/monthly-calendar', '일정 - 달력'],
  ['/weekly', '이번 주 소식 - 메모장'],
  ['/attendance', '출석 체크 - 계산기'],
  ['/dues', '회비 현황 - 메모장'],
  ['/settings', '설정 - 제어판'],
  ['/community', '커뮤니티 - 게시판'],
  ['/members', '회원 정보'],
  ['/booking', '동아리방 예약 - 달력'],
  ['/gatherings', '모임 - 탐색기'],
  ['/groups', '소모임 - 탐색기'],
  ['/hackathon', '해커톤 - 탐색기'],
  ['/rewards', '보상 - 탐색기'],
]

const PAGES: [RegExp, string][] = [
  [/^\/study\/algorithms\/\d+/, '문제 풀이 - 편집기'],
  [/^\/study\/ctf\/[^/]+/, 'CTF 문제 - 터미널'],
]

export const retroWindowTitle = (pathname: string) => PAGES.find(([pattern]) => pattern.test(pathname))?.[1] ?? TITLES.find(([prefix]) => pathname === prefix || pathname.startsWith(`${prefix}/`) || (prefix === '/activity' && pathname.startsWith('/activit')))?.[1] ?? 'COM’s'
