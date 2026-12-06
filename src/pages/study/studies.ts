// Registry of the /study pages. Plain data on purpose (no imports, no Vite-only syntax): the build
// config and the unit tests read it too, for page titles, link previews and the sitemap.
// The member-only markup of study <id> is served from backend/src/main/resources/study-lessons/<id>.html.

export interface Study {
  id: string
  title: string
  subtitle: string
  description: string
  tags: string[]
  /** localStorage key holding { [partId]: boolean } for the "done" checkboxes. */
  progressKey: string
}

export const STUDIES: Study[] = [
  {
    id: 'web',
    title: '웹 기초',
    subtitle: 'HTML · CSS · JavaScript',
    description: '처음 만드는 웹페이지. 예제를 바로 고쳐 보며 배워요.',
    tags: ['HTML', 'CSS', 'JavaScript'],
    progressKey: 'coms-web-study-progress',
  },
  {
    id: 'arduino',
    title: '아두이노 기초',
    subtitle: 'Arduino UNO · 회로 · 센서',
    description: 'LED부터 센서와 모터까지, 직접 만지는 하드웨어 첫걸음.',
    tags: ['Arduino', '회로', '센서'],
    progressKey: 'coms-arduino-study-progress',
  },
  {
    id: 'c',
    title: 'C 기초',
    subtitle: 'C 언어',
    description: '변수부터 포인터까지, 컴퓨터가 일하는 방식을 가까이에서.',
    tags: ['C', '포인터', '메모리'],
    progressKey: 'coms-c-study-progress',
  },
  {
    id: 'java',
    title: 'Java 기초',
    subtitle: 'Java 17+',
    description: '클래스와 객체로 프로그램을 짜는 객체지향 기본기.',
    tags: ['Java', '객체지향'],
    progressKey: 'coms-java-study-progress',
  },
  {
    id: 'python',
    title: 'Python 기초',
    subtitle: 'Python 3',
    description: '가장 쉽게 시작하는 프로그래밍. 문법부터 작은 프로그램까지.',
    tags: ['Python', '문법'],
    progressKey: 'coms-python-study-progress',
  },
  {
    id: 'sql',
    title: 'SQL 기초',
    subtitle: '테이블 · 조회 · 집계',
    description: '동아리 활동 데이터를 예로 들어 필요한 기록을 안전하게 찾습니다.',
    tags: ['SQL', '데이터베이스'],
    progressKey: 'coms-sql-study-progress',
  },
  {
    id: 'app',
    title: '앱 기초',
    subtitle: '화면 · 상태 · 데이터',
    description: '작은 앱의 화면을 설계하고 입력부터 저장까지 흐름을 그립니다.',
    tags: ['앱', 'UI', '상태'],
    progressKey: 'coms-app-study-progress',
  },
  {
    id: 'git',
    title: 'Git 협업 기초',
    subtitle: '기록 · 브랜치 · 리뷰',
    description: '내 작업을 기록하고 팀의 변경을 안전하게 합치는 기본 순서.',
    tags: ['Git', '협업'],
    progressKey: 'coms-git-study-progress',
  },
  {
    id: 'prompt',
    title: '프롬프트 실습',
    subtitle: '요청 · 검증 · 개인정보',
    description: 'AI에게 작업을 맡길 때 필요한 맥락과 확인 기준을 써 봅니다.',
    tags: ['프롬프트', 'AI'],
    progressKey: 'coms-prompt-study-progress',
  },
  {
    id: 'security',
    title: '보안 기초',
    subtitle: '웹 · 권한 · 운영',
    description: 'HTTP와 세션을 이해하고 안전한 접근 통제와 로그 점검을 연습합니다.',
    tags: ['웹 보안', '방어'],
    progressKey: 'coms-security-study-progress',
  },
]

export function findStudy(id: string | undefined) {
  return STUDIES.find((study) => study.id === id)
}
