import { Binary, BookOpen, CalendarClock, CircuitBoard, FlaskConical, FolderOpen, LogIn, Megaphone, MessagesSquare, Palette, Rocket, Sparkles, UserRound, type LucideIcon } from 'lucide-react'
import type { TourKind, TourSurface } from '../components/tour/tourState'

/**
 * The site tour ("튜토리얼"). Every step names real things the site has (see navGroups in
 * homeContent.ts and the routes in App.tsx). `targets` are CSS selectors for the elements the
 * step points at; `surface` opens the real menu or FAQ before its entries are brought into view.
 */
export type TourStep = {
  id: string
  icon: LucideIcon
  title: string
  body: string
  targets?: string[]
  surface?: TourSurface
}

const item = (group: string, path: string) => `[data-tour-group="${group}"] [data-tour-path="${path}"]`

const QUESTIONS_STEP: TourStep = {
  id: 'questions',
  icon: MessagesSquare,
  title: '질문하기',
  body: '자주 묻는 질문을 눌러 답을 확인하세요. 필요한 답이 없으면 이메일로 문의할 수 있어요.',
  surface: 'ask',
  targets: ['#coms-ask-panel'],
}

const GUEST_STEPS: TourStep[] = [
  {
    id: 'about',
    icon: Binary,
    title: "COM's는 이런 동아리예요",
    body: '광운대학교 컴퓨터 학술동아리예요. 정기 스터디에서 배우고 팀 프로젝트로 만들어 봅니다. 소개에서 활동을 확인하세요.',
    surface: 'club',
    targets: [item('club', '/about')],
  },
  {
    id: 'activities',
    icon: Sparkles,
    title: '이런 활동을 해요',
    body: '활동에서 세미나와 스터디, 프로젝트가 어떻게 이어지는지 살펴보세요.',
    surface: 'club',
    targets: [item('club', '/activities')],
  },
  {
    id: 'study-lab',
    icon: BookOpen,
    title: '읽고, 풀고, 만들어 봐요',
    body: '배움에서 과목과 알고리즘 문제를 고르세요. 회로 Lab에서는 아두이노 회로를 직접 구성할 수 있어요. 강의 실습과 컴파일은 로그인 후 이용해요.',
    surface: 'learn',
    targets: [item('learn', '/study'), item('learn', '/lab/')],
  },
  {
    id: 'projects',
    icon: CircuitBoard,
    title: '부원들이 만든 결과물',
    body: '프로젝트에서 제작 과정을 보세요. 위쪽 작품 탭에서 부원들이 만든 앱과 서비스를 열 수 있어요.',
    surface: 'club',
    targets: [item('club', '/projects')],
  },
  {
    id: 'recruit',
    icon: Rocket,
    title: '함께하고 싶다면',
    body: '지원하기에서 모집 안내를 확인하고 지원서를 작성하세요.',
    surface: 'club',
    targets: [item('club', '/recruit')],
  },
  QUESTIONS_STEP,
  {
    id: 'login',
    icon: LogIn,
    title: '이미 동아리원이라면',
    body: '공개 공지와 자료는 바로 읽을 수 있어요. 동아리원 계정으로 로그인하면 모임과 활동 기록에도 참여할 수 있어요.',
    targets: ['[data-tour="login"]'],
  },
]

const MEMBER_STEPS: TourStep[] = [
  {
    id: 'notices',
    icon: Megaphone,
    title: '공지사항',
    body: '멤버 메뉴의 공지에서 세미나와 운영 안내를 확인하세요.',
    surface: 'members',
    targets: [item('members', '/notices')],
  },
  {
    id: 'community',
    icon: MessagesSquare,
    title: '커뮤니티',
    body: '부원들과 질문하고 정보를 나눠 보세요.',
    surface: 'members',
    targets: [item('members', '/community')],
  },
  {
    id: 'resources',
    icon: FolderOpen,
    title: '자료실',
    body: '세미나 자료와 프로젝트 기록을 찾아보세요.',
    surface: 'members',
    targets: [item('members', '/resources')],
  },
  {
    id: 'records',
    icon: CalendarClock,
    title: '활동 기록과 일정',
    body: '동아리 메뉴의 활동에 활동 기록, 사진첩, 월별 일정이 탭으로 모여 있어요.',
    surface: 'club',
    targets: [item('club', '/activities')],
  },
  {
    id: 'study-progress',
    icon: BookOpen,
    title: '푼 문제가 쌓여요',
    body: '스터디 자료와 알고리즘 문제를 풀어 보세요. 진도와 코드는 이 브라우저에 저장됩니다.',
    surface: 'learn',
    targets: [item('learn', '/study')],
  },
  {
    id: 'lab',
    icon: FlaskConical,
    title: 'Lab',
    body: '배움 메뉴의 회로 Lab에서 아두이노 회로를 만들고 코드를 실행해 보세요.',
    surface: 'learn',
    targets: [item('learn', '/lab/')],
  },
  {
    id: 'appearance',
    icon: Palette,
    title: '화면 설정',
    body: '화면 맨 아래에서 테마와 화면 효과를 바꿔 보세요.',
    targets: ['[data-tour="appearance"]'],
  },
  QUESTIONS_STEP,
  {
    id: 'account',
    icon: UserRound,
    title: '계정 설정',
    body: '이름을 누르면 계정 설정이 열려요. 비밀번호와 알림 설정을 관리할 수 있어요.',
    targets: ['[data-tour="account"]'],
  },
]

export const TOUR_STEPS: Record<TourKind, TourStep[]> = { guest: GUEST_STEPS, member: MEMBER_STEPS }

const mobileSteps = (kind: TourKind): TourStep[] => [
  {
    id: 'menu-search',
    icon: Binary,
    title: '메뉴와 빠른 이동',
    body: '메뉴에서 동아리 소개와 배움, 프로젝트를 찾아보세요. 돋보기로 페이지를 바로 검색할 수 있어요.',
    surface: 'menu',
    targets: [item('club', '/about')],
  },
  {
    id: 'study-lab',
    icon: BookOpen,
    title: '스터디 자료와 회로 Lab',
    body: kind === 'guest'
      ? '배움에서 과목과 알고리즘 문제를 찾아보세요. 회로 Lab은 누구나 둘러볼 수 있어요. 강의 실습과 컴파일은 로그인 후 이용해요.'
      : '배움에서 강의를 읽고 문제를 풀어 보세요. 회로 Lab에서는 아두이노 회로를 만들고 코드를 실행할 수 있어요.',
    surface: 'learn',
    targets: [item('learn', '/study'), item('learn', '/lab/')],
  },
  {
    id: 'works',
    icon: CircuitBoard,
    title: '부원들의 작품',
    body: kind === 'guest'
      ? '프로젝트의 작품 탭에서 부원들이 만든 앱과 서비스를 열어 보세요.'
      : '프로젝트의 작품 탭에서 부원들의 앱과 서비스를 보고, 내 작품도 올려 보세요.',
    surface: 'club',
    targets: [item('club', '/projects')],
  },
  {
    id: 'appearance',
    icon: Palette,
    title: '내 화면 꾸미기',
    body: '화면 맨 아래에서 테마와 효과를 바꿀 수 있어요. 튜토리얼 시작을 누르면 다시 볼 수 있어요.',
    targets: ['[data-tour="appearance"]'],
  },
  QUESTIONS_STEP,
  {
    id: 'account',
    icon: kind === 'guest' ? LogIn : UserRound,
    title: kind === 'guest' ? '동아리원으로 시작하기' : '내 계정 확인하기',
    body: kind === 'guest'
      ? '메뉴에서 로그인하면 회원 전용 공지와 모임을 볼 수 있어요. 아직 동아리원이 아니라면 지원하기를 확인하세요.'
      : '메뉴에서 계정 설정을 열어 비밀번호와 알림을 관리하세요.',
    surface: 'account',
    targets: [kind === 'guest' ? '[data-tour="login"]' : '[data-tour="account"]'],
  },
]

export const MOBILE_TOUR_STEPS: Record<TourKind, TourStep[]> = {
  guest: mobileSteps('guest'),
  member: mobileSteps('member'),
}
