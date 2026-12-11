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
    id: 'web-intermediate',
    title: '웹 중급',
    subtitle: 'JavaScript 심화 · 비동기 · 폼 · 접근성',
    description: '기초 다음 단계. 비동기와 서버 통신, 폼 검증, 상태 관리, 반응형 레이아웃, 접근성까지 작은 프로젝트로 묶어요.',
    tags: ['JavaScript', '비동기', '접근성'],
    progressKey: 'coms-web-intermediate-study-progress',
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
    id: 'c-intermediate',
    title: 'C 중급',
    subtitle: '메모리 · 파일 · 자료구조',
    description: '동적 메모리와 안전한 문자열, 파일 입출력과 연결 리스트로 출석 기록 관리 프로그램까지 만들어 봅니다.',
    tags: ['C', '메모리', '자료구조'],
    progressKey: 'coms-c-intermediate-study-progress',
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
    id: 'python-intermediate',
    title: 'Python 중급',
    subtitle: '함수 · 클래스 · 테스트',
    description: '작은 프로그램을 끝까지 만들고 남의 코드를 읽는 힘. 모듈, 클래스, 예외, 제너레이터, 테스트까지.',
    tags: ['Python', '중급', '프로젝트'],
    progressKey: 'coms-python-intermediate-study-progress',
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
    id: 'sql-intermediate',
    title: 'SQL 중급',
    subtitle: '서브쿼리 · 윈도 · 인덱스',
    description: '기초에서 만든 동아리 데이터베이스를 이어서, 틀리기 쉬운 쿼리를 정확하게 쓰고 실행 계획으로 확인하는 힘. 서브쿼리, 조인, 윈도, 재귀, 설계, 인덱스까지.',
    tags: ['SQL', '중급', '프로젝트'],
    progressKey: 'coms-sql-intermediate-study-progress',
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
    id: 'cs-basics',
    title: '컴퓨터 기초',
    subtitle: '비트 · 인코딩 · 메모리',
    description: '2진수·16진수와 비트 연산, 정수 표현, 엔디언, 문자 인코딩, 메모리와 운영체제 개념을 파이썬과 C로 확인합니다.',
    tags: ['기초', 'CTF'],
    progressKey: 'coms-cs-basics-study-progress',
  },
  {
    id: 'linux-basics',
    title: '리눅스 기초',
    subtitle: '셸 · 권한 · 파이프',
    description: '터미널에서 파일과 권한, 프로세스, 파이프와 텍스트 도구, SSH를 다루고 실습 환경을 직접 만듭니다.',
    tags: ['리눅스', 'CTF'],
    progressKey: 'coms-linux-basics-study-progress',
  },
  {
    id: 'security',
    title: '보안 기초',
    subtitle: '웹 · 권한 · 운영',
    description: 'HTTP와 세션을 이해하고 안전한 접근 통제와 로그 점검을 연습합니다.',
    tags: ['웹 보안', '방어'],
    progressKey: 'coms-security-study-progress',
  },
  {
    id: 'crypto',
    title: '암호학 기초',
    subtitle: '해시 · 인증 · 암호 모드 · 공개키',
    description: '비밀번호 저장과 HMAC, 블록 암호의 운용 모드, 공개키를 작은 장난감 구현으로 직접 확인하고 안전하게 쓰는 법을 배웁니다.',
    tags: ['암호학', 'CTF'],
    progressKey: 'coms-crypto-study-progress',
  },
  {
    id: 'web-hacking',
    title: '웹 해킹',
    subtitle: 'HTTP · 인증 · 인젝션',
    description: 'HTTP 요청을 직접 읽고 인증, 접근 제어, 인젝션, XSS, SSRF를 공격자 시선으로 점검한 뒤 고치는 법을 배웁니다.',
    tags: ['웹 해킹', 'CTF'],
    progressKey: 'coms-web-hacking-study-progress',
  },
  {
    id: 'app-hacking',
    title: '앱 해킹',
    subtitle: 'APK · 저장소 · 동적 분석',
    description: '안드로이드 앱 구조와 디컴파일 결과를 읽고 로컬 저장소, 네트워크 설정, 난독화를 점검합니다.',
    tags: ['앱 보안', 'CTF'],
    progressKey: 'coms-app-hacking-study-progress',
  },
  {
    id: 'system-hacking',
    title: '시스템 해킹',
    subtitle: '권한 · 설정 · 하드닝',
    description: '리눅스와 윈도의 권한 모델을 이해하고 권한 경계를 깨는 설정 오류를 찾아 고칩니다.',
    tags: ['시스템 보안', 'CTF'],
    progressKey: 'coms-system-hacking-study-progress',
  },
  {
    id: 'pwnable',
    title: '포너블',
    subtitle: '메모리 · 스택 · 리버싱',
    description: '프로세스 메모리 구조, 메모리 안전성 버그와 완화 기법, 디스어셈블리 읽기를 다룹니다.',
    tags: ['포너블', '리버싱'],
    progressKey: 'coms-pwnable-study-progress',
  },
  {
    id: 'reversing',
    title: '리버싱',
    subtitle: 'x86-64 · Ghidra · IDA · 크랙미',
    description: '어셈블리 읽기, Ghidra와 IDA Free 정적 분석, gdb·x64dbg 동적 분석으로 크랙미를 푸는 법을 익힙니다.',
    tags: ['리버싱', 'CTF'],
    progressKey: 'coms-reversing-study-progress',
  },
  {
    id: 'log-analysis',
    title: '로그 분석',
    subtitle: '형식 · 집계 · 탐지',
    description: '웹·인증 로그를 명령줄과 Python으로 집계해 공격 흔적을 찾고 탐지 규칙을 만듭니다.',
    tags: ['로그', '관제'],
    progressKey: 'coms-log-analysis-study-progress',
  },
  {
    id: 'forensics',
    title: '디지털 포렌식',
    subtitle: '시그니처 · 타임라인 · 패킷',
    description: '파일 시그니처, 메타데이터, 타임라인, 아티팩트, 패킷, 스테가노그래피로 증거를 복원합니다.',
    tags: ['포렌식', 'CTF'],
    progressKey: 'coms-forensics-study-progress',
  },
  {
    id: 'misc',
    title: 'MISC',
    subtitle: '인코딩 · 파일 형식 · 자동화',
    description: '인코딩과 고전 암호, 파일 형식, Python 자동화로 MISC 문제를 푸는 전략을 익힙니다.',
    tags: ['MISC', 'CTF'],
    progressKey: 'coms-misc-study-progress',
  },
]

export function findStudy(id: string | undefined) {
  return STUDIES.find((study) => study.id === id)
}
