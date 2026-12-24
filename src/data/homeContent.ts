import {
  Binary,
  BookOpen,
  CalendarClock,
  UserPlus,
  CalendarDays,
  CircuitBoard,
  Code2,
  ClipboardCheck,
  Rocket,
  Sparkles,
  Dices,
  Flag,
  FlaskConical,
  FolderOpen,
  Gamepad2,
  Grid3x3,
  Images,
  Mail,
  HeartHandshake,
  Megaphone,
  MessagesSquare,
  Users,
  Crown,
  Trophy,
  type LucideIcon,
  Presentation,
} from 'lucide-react'
import { ActivityCategory } from '../contract/enums'
import { enumLabels } from '../contract/labels'

export const activityDetails = [
  {
    title: '정기 세미나',
    description: '프로그래밍 기초, 웹 개발, 알고리즘, 컴퓨터 구조처럼 학기 중 꾸준히 다루기 좋은 주제를 정해 함께 학습합니다.',
  },
  {
    title: '수준별 스터디',
    description: '처음 시작하는 부원은 기초 문법과 개발 환경부터 익히고, 기존 부원은 관심 분야별로 심화 스터디를 운영합니다.',
  },
  {
    title: '팀 프로젝트',
    description: '웹사이트, 앱, 아두이노, 자동화 도구 등 실제로 사용할 수 있는 결과물을 목표로 기획부터 구현까지 경험합니다.',
  },
  {
    title: '선후배 교류',
    description: '수강 과목, 공모전, 진로, 개발 학습 방법에 대한 경험을 공유하며 서로의 성장을 돕는 커뮤니티를 만듭니다.',
  },
]

export const projectDetails = [
  {
    title: 'COM\'s Official Website',
    kind: '웹',
    description: '동아리 소개, 공지사항, 자료실, 커뮤니티를 담는 공식 웹사이트입니다. React, Vite, Tailwind CSS를 활용해 실제 서비스 형태로 개발합니다.',
  },
  {
    title: 'Arduino Basic Class',
    kind: 'IoT',
    description: '아두이노를 처음 접하는 부원을 위해 회로 연결, 센서 입력, 간단한 제어 로직을 단계별로 익히는 교육형 프로젝트입니다.',
  },
  {
    title: 'Web Development Study',
    kind: '웹',
    description: 'HTML, CSS, JavaScript, React를 기반으로 화면 설계와 컴포넌트 구현을 연습하고, 작은 기능을 직접 완성해 봅니다.',
  },
  {
    title: '자유 주제 제작',
    kind: '자유 주제',
    description: '부원들이 관심 있는 아이디어를 팀으로 발전시켜 웹 서비스, 앱, 자동화 프로그램, 학습 도구 등 다양한 결과물을 제작합니다.',
  },
]

export const heroHighlights = [
  { label: 'Weekly', value: 'Seminar', detail: '기초와 심화가 이어지는 학습 루틴' },
  { label: 'Team', value: 'Project', detail: '아이디어를 실제 서비스로 제작' },
  { label: 'Campus', value: 'Network', detail: '선후배가 함께 나누는 개발 경험' },
]

export const experiencePills = ['Beginner friendly', 'React · Vite', 'Arduino', 'Study archive', 'Community']

export const showcaseItems = [
  {
    eyebrow: 'Learn',
    title: '학습 흐름을 한눈에.',
    body: '정기 세미나, 수준별 스터디, 자료실이 하나의 흐름으로 이어집니다.',
    target: 'activities',
  },
  {
    eyebrow: 'Build',
    title: '만들면서 성장.',
    body: '웹사이트와 교육 프로젝트를 통해 실제로 쓰이는 결과물을 완성합니다.',
    target: 'projects',
  },
  {
    eyebrow: 'Join',
    title: '처음이어도 괜찮게.',
    body: '개발 경험이 적어도 함께 따라올 수 있는 활동 구조를 만듭니다.',
    target: 'recruit',
  },
]

export const activityHubItems = [
  {
    title: '공지사항',
    body: '모집, 세미나, 운영 안내를 빠르게 확인합니다.',
    route: '/notices',
    cta: '공지 보기',
  },
  {
    title: '커뮤니티',
    body: '질문, 프로젝트 모집, 활동 후기를 부원들과 나눕니다.',
    route: '/community',
    cta: '커뮤니티 열기',
  },
  {
    title: '자료실',
    body: '세미나 자료와 프로젝트 기록을 다시 찾아봅니다.',
    route: '/resources',
    cta: '자료 찾기',
  },
]

export const companionServices = [
  {
    title: 'COMS 월드컵',
    eyebrow: 'Worldcup',
    body: '둘 중 하나를 고르며 개발 언어, 야식, 밈, 세미나 주제의 최종 우승자를 뽑는 COMS 미니게임입니다.',
    href: 'https://coms.kw.ac.kr/worldcup/',
    domain: 'coms.kw.ac.kr/worldcup',
  },
  {
    title: 'COMS 티어표',
    eyebrow: 'Tier board',
    body: '언어, 프레임워크, 프로젝트, 활동 주제를 S/A/B/C/D로 나누고 공유하는 COMS 티어표 도구입니다.',
    href: 'https://coms.kw.ac.kr/tier/',
    domain: 'coms.kw.ac.kr/tier',
  },
  {
    title: 'Food Club',
    eyebrow: 'Meal loop',
    body: '부원들과 밥 약속과 맛집 후보를 가볍게 모으는 식사 모임 허브입니다.',
    href: 'https://coms.kw.ac.kr/foodclub/',
    domain: 'coms.kw.ac.kr/foodclub',
  },
  {
    title: 'TeamMate',
    eyebrow: 'Team randomizer',
    body: '스터디와 프로젝트 팀을 조건에 맞춰 빠르게 나누는 팀 편성 도구입니다.',
    href: 'https://coms.kw.ac.kr/team-randomizer/',
    domain: 'coms.kw.ac.kr/team-randomizer',
  },
  {
    title: 'Game Club',
    eyebrow: 'Playground',
    body: '동아리 안에서 함께 즐길 수 있는 작은 게임과 이벤트 공간입니다.',
    href: 'https://coms.kw.ac.kr/gameclub/',
    domain: 'coms.kw.ac.kr/gameclub',
  },
  {
    title: 'KW Mate',
    eyebrow: 'Campus utility',
    body: '광운대 생활에 필요한 연결과 정보를 더 쉽게 찾도록 돕는 서비스입니다.',
    href: 'http://kwmate.com/',
    domain: 'kwmate.com',
  },
  {
    title: 'Daily Coding',
    eyebrow: 'Practice',
    body: '매일 코딩 문제와 기록을 이어가며 학습 루틴을 만드는 연습 공간입니다.',
    href: 'https://dailycoding-final.com/',
    domain: 'dailycoding-final.com',
  },
  {
    title: 'BugSnap',
    eyebrow: 'Bug report',
    body: '오류 화면 스크린샷을 올리면 OCR로 텍스트를 추출해 GitHub Issue용 버그 리포트 초안을 만들어주는 도구입니다.',
    href: 'https://coms.kw.ac.kr/BugSnap/',
    domain: 'coms.kw.ac.kr/BugSnap',
  },
  {
    title: 'LogDoctor',
    eyebrow: 'Log triage',
    body: '서버 에러 로그를 붙여넣으면 원인 후보와 확인·해결 절차를 정리해주는 개발자용 로그 분석 도구입니다.',
    href: 'https://coms.kw.ac.kr/LogDoctor/',
    domain: 'coms.kw.ac.kr/LogDoctor',
  },
  {
    title: 'PRDoctor',
    eyebrow: 'PR review',
    body: 'GitHub PR 링크를 넣으면 변경 요약, 위험도, 보안 경고, 테스트 목록, 리뷰 코멘트 초안을 정리해주는 코드 리뷰 보조 도구입니다.',
    href: 'https://coms.kw.ac.kr/PRDoctor',
    domain: 'coms.kw.ac.kr/PRDoctor',
  },
]

export const sectionMetrics = {
  about: [
    { value: 'Central', label: '광운대 중앙 동아리' },
    { value: 'Build', label: '팀 제작 중심 활동' },
    { value: 'Share', label: '선후배 경험 공유' },
  ],
  activities: [
    { value: '01', label: '기초 세미나' },
    { value: '02', label: '수준별 스터디' },
    { value: '03', label: '팀 프로젝트' },
  ],
  projects: [
    { value: 'Web', label: '공식 웹사이트' },
    { value: 'IoT', label: '아두이노 교육' },
    { value: 'App', label: '자유 제작' },
  ],
  recruit: [
    { value: 'Step 1', label: '지원서 작성' },
    { value: 'Step 2', label: '내부 확인' },
    { value: 'Step 3', label: '정기 활동' },
  ],
}

export const visualDetails = {
  about: {
    title: 'Club OS',
    subtitle: 'Study · Build · Share',
    rows: ['학습 로드맵', '프로젝트 트랙', '커뮤니티 로그'],
  },
  activities: {
    title: 'Learning Stack',
    subtitle: 'Seminar · Study · Review',
    rows: ['기초 세미나', '분야별 스터디', '코드 리뷰'],
  },
  projects: {
    title: 'Project Lab',
    subtitle: 'Prototype · Launch · Iterate',
    rows: ['서비스 기획', '프론트엔드 구현', '배포와 개선'],
  },
  recruit: {
    title: 'Join Flow',
    subtitle: 'Apply · Meet · Start',
    rows: ['지원서 제출', '개별 안내', '오리엔테이션'],
  },
}

export const sectionMeta = {
  about: {
    eyebrow: 'About COM\'s',
  },
  activities: {
    eyebrow: 'Activities',
  },
  projects: {
    eyebrow: 'Projects',
  },
  recruit: {
    eyebrow: 'Recruit',
  },
}

export const sectionStories = {
  about: {
    title: '배운 건 만들어 보고, 만든 건 함께 나눕니다.',
    body: 'COM\'s는 세미나, 스터디, 프로젝트, 커뮤니티가 하나의 흐름으로 이어지는 중앙 컴퓨터 학술동아리입니다. 처음 배우는 사람도, 이미 만들고 있는 사람도 각자의 속도로 합류할 수 있습니다.',
    primary: 'About 더 알아보기',
    secondary: '활동 보기',
  },
  activities: {
    title: '기초부터 실전까지, 매주 이어지는 학습 루틴.',
    body: '정기 세미나와 수준별 스터디로 기초를 쌓고, 코드 리뷰와 작은 제작 과제로 배운 내용을 바로 손에 익힙니다.',
    primary: '활동 더 보기',
    secondary: '프로젝트 보기',
  },
  projects: {
    title: '아이디어를 실제 서비스와 제작물로.',
    body: '공식 웹사이트, 아두이노 교육, 웹 개발 스터디처럼 동아리 안에서 쓰이고 남는 결과물을 함께 설계하고 배포합니다.',
    primary: '프로젝트 더 보기',
    secondary: 'GitHub 열기',
  },
  recruit: {
    title: '함께 배울 다음 멤버를 기다립니다.',
    body: '전공이나 개발 경험보다 중요한 것은 꾸준히 배우고 만들어 보려는 마음입니다. 지원서는 로그인 없이 제출할 수 있고, 운영진 확인 후 개별 안내가 진행됩니다.',
    primary: '지원서 작성하기',
    secondary: '모집 공지 보기',
  },
}

export const activitiesDetailCards = [
  {
    title: '정기 세미나',
    eyebrow: 'Weekly seminar',
    body: '프로그래밍 기초, 웹 개발, 알고리즘, 컴퓨터 구조처럼 학기 중 꾸준히 다룰 주제를 정해 함께 학습합니다.',
    icon: Binary,
  },
  {
    title: '분야별 스터디',
    eyebrow: 'Focused study',
    body: '처음 시작하는 부원부터 기존 부원까지 각자 관심 분야에 맞춰 프론트엔드, 백엔드, 임베디드, 알고리즘 등을 나눠 공부합니다.',
    icon: Sparkles,
  },
  {
    title: '코드 리뷰',
    eyebrow: 'Review loop',
    body: '스터디와 프로젝트에서 작성한 코드를 공유하고, 더 읽기 좋은 구조와 협업 방식을 함께 익힙니다.',
    icon: CircuitBoard,
  },
]

export const activitiesDetailFlow = [
  ['01', '기초를 맞춥니다', '새로운 주제를 시작하기 전 필요한 개념을 함께 정리하고, 따라올 수 있는 기준을 맞춥니다.'],
  ['02', '작게 실습합니다', '배운 내용을 작은 과제와 예제로 바로 적용하면서 손으로 익히는 시간을 만듭니다.'],
  ['03', '서로 설명합니다', '모르는 지점을 질문하고, 이해한 내용을 다시 설명하며 학습을 오래 남깁니다.'],
  ['04', '프로젝트로 연결합니다', '활동에서 배운 내용이 실제 제작과 포트폴리오로 이어지도록 프로젝트 주제를 찾습니다.'],
]

export const activitiesDetailTopics = [
  'HTML, CSS, JavaScript, React 기반 웹 개발',
  'C, Python, Java 등 프로그래밍 기초와 문제 해결',
  'Arduino와 센서를 활용한 임베디드 실습',
  'Git, GitHub, 협업 도구를 활용한 팀 개발',
  '공모전, 해커톤, 개인 프로젝트 준비',
]

export const calendarWeekdays = ['월', '화', '수', '목', '금', '토', '일']
export const calendarMonthOptions = Array.from({ length: 12 }, (_, index) => ({
  value: index,
  label: `${index + 1}월`,
}))

// Keys bound to the canonical ClubActivity.Category enum (drift-guarded).
export const clubActivityCategories = Object.entries(
  enumLabels(ActivityCategory, {
    [ActivityCategory.GENERAL]: '일반',
    [ActivityCategory.SEMINAR]: '세미나',
    [ActivityCategory.STUDY]: '스터디',
    [ActivityCategory.PROJECT]: '프로젝트',
    [ActivityCategory.MEETING]: '회의',
    [ActivityCategory.RECRUIT]: '모집',
    [ActivityCategory.EVENT]: '행사',
    [ActivityCategory.MT]: 'MT',
    [ActivityCategory.ACHIEVEMENT]: '성과',
  }),
)

export const projectsDetailCards = [
  {
    title: 'Official Website',
    eyebrow: 'Service project',
    body: '동아리 소개, 공지사항, 자료실, 커뮤니티를 담는 공식 웹사이트를 실제 서비스 형태로 개발하고 개선합니다.',
    icon: CircuitBoard,
  },
  {
    title: 'Arduino Class',
    eyebrow: 'Hardware lab',
    body: '초급자를 위한 아두이노 기초 교육을 통해 센서 입력, 회로 연결, 간단한 제어 로직을 단계별로 익힙니다.',
    icon: Binary,
  },
  {
    title: 'Web Study Build',
    eyebrow: 'Frontend track',
    body: 'HTML, CSS, JavaScript, React를 기반으로 화면 설계와 컴포넌트 구현을 연습하고 작은 기능을 직접 완성합니다.',
    icon: Sparkles,
  },
]

export const projectsDetailFlow = [
  ['01', '문제를 정합니다', '동아리 안팎에서 필요한 기능이나 만들고 싶은 아이디어를 모아 프로젝트 주제로 정리합니다.'],
  ['02', '역할을 나눕니다', '기획, 디자인, 프론트엔드, 백엔드, 하드웨어 등 필요한 역할을 나누고 협업 방식을 정합니다.'],
  ['03', '작게 출시합니다', '완벽한 완성보다 사용 가능한 첫 버전을 빠르게 만들고 실제 피드백을 받습니다.'],
  ['04', '계속 개선합니다', '코드 리뷰와 회고를 통해 다음 프로젝트에서 더 좋은 구조와 경험을 가져갑니다.'],
]

export const projectsDetailOutputs = [
  'COM\'s 공식 웹사이트와 운영 도구',
  '아두이노 기초 교육용 실습 예제',
  '웹 개발 스터디 결과물과 개인 포트폴리오',
  '공모전, 해커톤, 자유 주제 제작물',
  '동아리 자료실과 커뮤니티 개선 기능',
]

export const accentSwatches = [
  { name: 'Apple Blue', value: '#0071e3' },
  { name: 'Graphite', value: '#3c3c43' },
  { name: 'Rose', value: '#d70015' },
  { name: 'Amber', value: '#ff9f0a' },
  { name: 'Violet', value: '#8e5cf7' },
]

// The home tools row lists these; navGroups below takes its entries and tabs from the same objects.
export const activitySectionNavItems = [
  {
    id: 'activity-log',
    label: 'Activity log',
    hint: '활동 기록',
    path: '/activity-log',
    icon: Sparkles,
    auth: true,
    accent: 'text-rose-400',
  },
  {
    id: 'monthly-calendar',
    label: 'Monthly calendar',
    hint: '월별 일정',
    path: '/monthly-calendar',
    icon: CalendarDays,
    auth: true,
    accent: 'text-sky-500',
  },
  {
    id: 'activity-events',
    label: 'Events',
    hint: '회지·인기투표',
    path: '/activity-events',
    icon: Rocket,
    auth: true,
    accent: 'text-violet-500',
  },
  {
    id: 'gatherings',
    label: 'Gather',
    hint: '모임 신청',
    path: '/gatherings',
    icon: UserPlus,
    auth: true,
    accent: 'text-sky-500',
  },
  {
    id: 'meet',
    label: 'Meet',
    hint: '일정 조율',
    path: '/meet',
    icon: CalendarClock,
    auth: true,
    accent: 'text-sky-500',
  },
  {
    id: 'attendance',
    label: 'Attendance',
    hint: '출석 체크',
    path: '/attendance',
    icon: ClipboardCheck,
    auth: true,
    accent: 'text-sky-500',
  },
  {
    id: 'draw',
    label: 'Draw',
    hint: '조 편성·뽑기',
    path: '/draw',
    icon: Dices,
    accent: 'text-violet-500',
  },
]

export type NavItem = {
  id: string
  /** Korean name, shown first. */
  label: string
  /** The English name, shown small beside it. */
  sub: string
  path: string
  icon: LucideIcon
  /** Members only: a guest sees the lock and lands on the login guide. */
  auth?: boolean
  /** Extra words the quick jump matches (the old short descriptions, other spellings). */
  keywords?: string
  /** The pages behind this entry, the entry's own page first: tabs at the top of each of them (components/SectionTabs.tsx). */
  tabs?: NavItem[]
}

export type NavGroup = { id: string; label: string; sub: string; items: NavItem[] }

const fromActivityItem = (id: string): NavItem => {
  const item = activitySectionNavItems.find((entry) => entry.id === id)
  if (!item) throw new Error(`Unknown activity nav item: ${id}`)
  return { id, label: item.hint, sub: item.label, path: item.path, icon: item.icon, ...('auth' in item && item.auth ? { auth: true } : {}) }
}

/** An entry that opens the first of its pages. `sub` names the others, so a page behind a tab can still be found in the menu. */
const hub = (entry: Pick<NavItem, 'id' | 'label' | 'sub'>, tabs: NavItem[]): NavItem => ({ ...entry, path: tabs[0].path, icon: tabs[0].icon, tabs })

/**
 * The menu, in three groups: the one source for the header bar and its panel, the phone menu and the footer.
 * Pages that belong together share one entry and are tabs of each other. Lab (/lab/), the rolling paper
 * (/snowdrop/) and the party games (/party/) are separate apps, not router pages (see isFullPageLink).
 */
export const navGroups: NavGroup[] = [
  {
    id: 'club',
    label: '동아리',
    sub: 'Club',
    items: [
      hub({ id: 'about', label: '소개', sub: '회장단 · 수상 · 협업 · 후원' }, [
        { id: 'about', label: '소개', sub: 'About', path: '/about', icon: Binary, keywords: '정체성' },
        { id: 'officers', label: '역대 회장단', sub: 'Officers', path: '/officers', icon: Crown, auth: true, keywords: '회장 부회장 회장단 역대 임원 임기 대 기수' },
        { id: 'records', label: '수상 기록', sub: 'Records', path: '/records', icon: Trophy, keywords: '수상 대회 입상 메달 ICPC UCPC SCPC CTF 해커톤 공모전 기록' },
        { id: 'contact', label: '협업 제안', sub: 'Collaborate', path: '/contact', icon: HeartHandshake, keywords: '문의 공동 행사 연합' },
        { id: 'sponsors', label: '후원', sub: 'Sponsors', path: '/sponsors', icon: HeartHandshake },
      ]),
      hub({ id: 'activities', label: '활동', sub: '기록 · 사진첩 · 월별 일정' }, [
        { id: 'activities', label: '활동', sub: 'Activities', path: '/activities', icon: Sparkles, keywords: '세미나·스터디' },
        fromActivityItem('activity-log'),
        { id: 'albums', label: '사진첩', sub: 'Albums', path: '/albums', icon: Images, keywords: '사진 앨범 행사 MT 해커톤' },
        fromActivityItem('monthly-calendar'),
      ]),
      hub({ id: 'projects', label: '프로젝트', sub: '작품 · 팀 프로젝트 · 해커톤' }, [
        { id: 'projects', label: '프로젝트', sub: 'Projects', path: '/projects', icon: CircuitBoard, keywords: '실전 제작' },
        { id: 'apps', label: '작품', sub: 'Works', path: '/apps', icon: Grid3x3, keywords: '작품 앱 미니앱' },
        { id: 'team-projects', label: '팀 프로젝트', sub: 'Team Projects', path: '/team-projects', icon: Users, auth: true, keywords: '팀프 팀 프로젝트 주제 선정 개발 계획서 중간 점검 최종 발표 제출' },
        { id: 'hackathon', label: '해커톤', sub: 'Hackathon', path: '/hackathon', icon: ClipboardCheck, keywords: '졸업생 투표 해커톤 평가 피드백 아카이브 기록 결과' },
      ]),
      { id: 'booking', label: '예약·대여', sub: 'Booking', path: '/booking', icon: CalendarClock, auth: true, keywords: '403호 동아리방 예약 장비 대여 노트북 빌리기' },
      { id: 'recruit', label: '지원하기', sub: 'Recruit', path: '/recruit', icon: Rocket, keywords: '지원 안내' },
    ],
  },
  {
    id: 'learn',
    label: '배움',
    sub: 'Learn',
    items: [
      { id: 'study', label: '스터디 자료', sub: 'Study', path: '/study', icon: BookOpen, keywords: '스터디 자료' },
      { id: 'study-groups', label: '스터디 모임', sub: 'Study Groups', path: '/study/groups', icon: Presentation, keywords: '스터디장 같이 공부 모집 과제' },
      { id: 'algorithms', label: '알고리즘 문제', sub: 'Algorithms', path: '/study/algorithms', icon: Code2, keywords: '오늘의 문제 주간 문제 코딩테스트 코테' },
      { id: 'ctf-practice', label: 'CTF 문제실', sub: 'CTF', path: '/study/ctf', icon: Flag, keywords: '보안 실습 플래그 웹 앱 로그 네트워크 포렌식 암호' },
      { id: 'lab', label: '회로 Lab', sub: 'Lab', path: '/lab/', icon: FlaskConical, keywords: '회로 시뮬레이터 circuit lab 아두이노' },
      { id: 'external-opportunities', label: '외부 일정', sub: 'Opportunities', path: '/opportunities', icon: CalendarDays, keywords: '해커톤 코딩 대회 공모전 싸피 SSAFY 소마 SW마에스트로 부트캠프 교육 모집' },
    ],
  },
  {
    id: 'members',
    label: '멤버',
    sub: 'Members',
    items: [
      { id: 'notices', label: '공지', sub: 'Notices', path: '/notices', icon: Megaphone },
      { id: 'community', label: '커뮤니티', sub: 'Community', path: '/community', icon: MessagesSquare, auth: true },
      { id: 'resources', label: '자료실', sub: 'Resources', path: '/resources', icon: FolderOpen },
      hub({ id: 'club-groups', label: '모임', sub: '소모임 · 신청 · 일정 조율 · 출석' }, [
        { id: 'club-groups', label: '소모임', sub: 'Groups', path: '/groups', icon: Users, keywords: '소모임 관심사 모임 대화방 공지' },
        fromActivityItem('gatherings'),
        fromActivityItem('meet'),
        fromActivityItem('attendance'),
        fromActivityItem('draw'),
      ]),
      fromActivityItem('activity-events'),
      { id: 'rolling-paper', label: '롤링 페이퍼', sub: 'Rolling Paper', path: '/snowdrop/', icon: Mail, auth: true, keywords: '편지 답장 크리스마스 연말 눈꽃편지 snowdrop' },
      { id: 'party', label: '파티 게임', sub: 'Party', path: '/party/', icon: Gamepad2, auth: true, keywords: '게임 소모임 대회 미니게임 보드게임 컴스 마블 그림 맞히기 그림 퀴즈 COM party' },
      { id: 'club-forms', label: '신청·수요조사', sub: 'Forms', path: '/forms', icon: ClipboardCheck, auth: true, keywords: '접수 설문 참가 신청' },
    ],
  },
]

/** The pages of one menu entry: its tabs, or the entry itself. */
export const navItemPages = (item: NavItem): NavItem[] => item.tabs ?? [item]

/** Every page of the menu, tabs included: quick jump, visit counts, member-only marks and page names read this. */
export const navPages: NavItem[] = navGroups.flatMap((group) => group.items).flatMap(navItemPages)
