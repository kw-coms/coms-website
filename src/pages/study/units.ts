// Unit and Path metadata for the learning pages (/study/units/:id, /study/paths/:id).
// A Unit is one study course (studies.ts + studyOutline.ts); a Path is one roadmap track (roadmap/roadmapData.ts), so the order of
// units in a path is derived from ROADMAP_TRACKS and ROADMAP_EDGES, never repeated here. This file holds only what no other file knows:
// the wording (summary, keywords, outcomes, audience, prerequisites), the tier and the time estimate, written from each course's chapters.
// tests/studyUnits.test.mjs fails when a course has no entry or an entry is incomplete.
import { ROADMAP_EDGES, ROADMAP_TRACKS } from './roadmap/roadmapData'

export const TIER_LABELS = ['입문', '기초', '중급', '심화', '전문'] as const
export type Tier = 0 | 1 | 2 | 3 | 4

export interface UnitMeta {
  /** One sentence, shown on cards. */
  summary: string
  /** 3-5 chips. */
  keywords: string[]
  /** 이런 내용을 배워요 (4-6). */
  outcomes: string[]
  /** 이런 분께 추천해요 (2-3). */
  audience: string[]
  /** 이런 선수 지식이 필요해요 (1-3). */
  prerequisites: string[]
  tier: Tier
  /** Estimated reading and practice time of the lessons, in minutes. */
  minutes: number
}

export const formatMinutes = (minutes: number) => {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return h && m ? `약 ${h}시간 ${m}분` : h ? `약 ${h}시간` : `약 ${m}분`
}

export const UNITS: Record<string, UnitMeta> = {
  web: {
    summary: 'HTML, CSS, JavaScript로 첫 웹페이지를 만들고 할 일 목록까지 완성해요.',
    keywords: ['HTML', 'CSS', 'JavaScript', '웹페이지'],
    outcomes: ['HTML로 제목, 목록, 링크, 입력 양식의 뼈대를 짜요', 'CSS로 색, 여백, 가로 배치를 꾸며요', 'JavaScript로 클릭과 입력에 반응하는 동작을 넣어요', '예제를 고쳐 보며 결과를 바로 확인하는 습관을 들여요', '할 일 목록 실습으로 세 가지를 한 화면에 합쳐요'],
    audience: ['웹페이지를 처음 만들어 보는 분', '프런트엔드 개발의 기본기를 다지고 싶은 분'],
    prerequisites: ['기본적인 컴퓨터 사용 능력'],
    tier: 0, minutes: 150,
  },
  'web-intermediate': {
    summary: '비동기와 서버 통신, 폼 검증, 상태 관리, 접근성을 익혀 스터디 신청 게시판을 완성해요.',
    keywords: ['비동기', 'fetch', '폼 검증', '상태 관리', '접근성'],
    outcomes: ['클로저와 복사의 함정을 알고 데이터를 안전하게 다뤄요', 'Promise와 async/await로 순서와 동시 실행을 구분해요', '서버 응답의 상태 코드를 읽고 불러오는 중, 비어 있음, 오류 화면을 만들어요', '폼 입력을 검사하고 접근성 있는 오류 안내를 보여 줘요', 'state와 render로 화면을 일관되게 그리고 저장해요', '반응형 레이아웃, 다크 모드, 키보드 접근성을 점검해요'],
    audience: ['웹 기초를 끝내고 한 단계 더 나아가고 싶은 분', '서버와 통신하는 화면을 직접 만들어 보고 싶은 분', '프레임워크를 배우기 전에 기본기를 다지고 싶은 분'],
    prerequisites: ['웹 기초 과정(HTML, CSS, JavaScript)'],
    tier: 2, minutes: 280,
  },
  arduino: {
    summary: 'LED부터 센서와 모터까지, 회로를 직접 꾸미고 코드로 움직여요.',
    keywords: ['Arduino', '회로', '센서', 'PWM', '시리얼'],
    outcomes: ['아두이노 보드의 기본 구조와 회로 기초를 이해해요', '버튼 같은 디지털 입력을 읽고 반응해요', '시리얼 통신으로 값을 확인하며 디버깅해요', '아날로그 입력과 PWM으로 밝기와 속도를 조절해요', '센서와 액추에이터를 연결해 거리 경보기를 만들어요'],
    audience: ['하드웨어를 직접 만져 보고 싶은 분', '코드로 실제 물건을 움직이는 경험이 필요한 분'],
    prerequisites: ['변수와 조건문 정도의 프로그래밍 경험이면 충분해요'],
    tier: 1, minutes: 240,
  },
  c: {
    summary: '변수부터 포인터와 구조체까지, 컴퓨터가 일하는 방식을 C로 배워요.',
    keywords: ['C 언어', '포인터', '메모리', '구조체', '배열'],
    outcomes: ['변수와 자료형, 연산자와 조건문을 익혀요', '반복문과 배열, 문자열로 데이터를 다뤄요', '함수로 코드를 나누고 재사용해요', '포인터로 메모리 주소와 값의 관계를 이해해요', '구조체로 관련된 값을 묶어 숫자 맞히기 게임을 만들어요'],
    audience: ['프로그래밍을 처음 시작하는 분', '메모리와 포인터를 제대로 이해하고 싶은 분', '리버싱과 포너블로 이어가고 싶은 분'],
    prerequisites: ['기본적인 컴퓨터 사용 능력'],
    tier: 1, minutes: 330,
  },
  'c-intermediate': {
    summary: 'C 기초 다음 단계로 힙 메모리와 파일, 연결 리스트를 익혀 작은 프로그램을 끝까지 만들어요.',
    keywords: ['C 언어', '동적 메모리', '파일 입출력', '연결 리스트', 'qsort'],
    outcomes: ['이중 포인터, 포인터 연산, const로 포인터를 정확히 읽을 수 있어요', 'malloc과 free로 메모리를 빌리고 소유자를 정해 누수와 해제 후 사용을 피할 수 있어요', 'fgets, snprintf, sscanf로 입력 한 줄을 넘치지 않게 읽고 쪼갤 수 있어요', '구조체와 enum으로 자료를 설계하고 여러 파일로 나누어 Makefile로 빌드할 수 있어요', '파일을 열고 읽고 쓰며 모든 반환값과 errno를 확인할 수 있어요', '연결 리스트와 큐를 만들고 qsort와 주소 새니타이저로 완성한 프로그램을 검사할 수 있어요'],
    audience: ['C 기초 스터디를 마치고 다음 단계가 궁금한 분', '포인터와 메모리를 제대로 다룬 작은 프로젝트를 만들어 보고 싶은 분', '포너블과 리버싱을 배우기 전에 C의 메모리 모델을 다지고 싶은 분'],
    prerequisites: ['이 사이트의 C 기초 스터디 수준 (포인터, 배열, 구조체, 함수)'],
    tier: 2, minutes: 420,
  },
  java: {
    summary: '클래스와 객체로 프로그램을 짜는 객체지향의 기본기를 Java로 익혀요.',
    keywords: ['Java', '객체지향', '클래스', '상속', '예외 처리'],
    outcomes: ['첫 프로그램의 구조와 변수, 자료형을 이해해요', '입력을 받고 조건문과 반복문으로 흐름을 제어해요', '배열과 ArrayList로 여러 값을 다뤄요', '메서드와 클래스로 코드를 객체 단위로 나눠요', '상속, 인터페이스, 예외 처리를 익혀 성적 관리 프로그램을 만들어요'],
    audience: ['객체지향 프로그래밍을 처음 배우는 분', '안드로이드나 백엔드 개발로 나아가고 싶은 분'],
    prerequisites: ['변수와 조건문, 반복문 같은 프로그래밍 기초 개념'],
    tier: 1, minutes: 360,
  },
  'java-intermediate': {
    summary: 'Java 기초 다음 단계로, 컬렉션과 제네릭부터 예외 설계와 스트림까지 익혀 출석 집계 프로그램을 만들어요.',
    keywords: ['Java', '컬렉션', '제네릭', '예외 설계', '스트림'],
    outcomes: ['List, Set, Map을 목적에 맞게 골라 쓸 수 있어요', '제네릭 메서드와 클래스를 읽고 만들 수 있어요', '인터페이스와 추상 클래스를 구분해 설계할 수 있어요', '예외를 만들고 알맞은 층에서 한 번만 처리할 수 있어요', '불변 객체와 record로 값을 안전하게 다룰 수 있어요', '스트림으로 걸러 모으고 파일과 테스트까지 갖춘 프로그램을 만들 수 있어요'],
    audience: ['Java 기초를 마치고 더 큰 프로그램을 짜고 싶은 분', '백엔드(Spring) 개발로 나아가고 싶은 분'],
    prerequisites: ['Java 기초 과정 (클래스, 객체, 상속, 기본 예외 처리)'],
    tier: 2, minutes: 420,
  },
  python: {
    summary: '가장 쉽게 시작하는 프로그래밍으로 문법부터 단어장 퀴즈까지 만들어요.',
    keywords: ['Python', '자료구조', '함수', '모듈', '예외 처리'],
    outcomes: ['값과 변수, 조건문과 반복문을 익혀요', '리스트와 딕셔너리 같은 자료구조를 다뤄요', '문자열을 자르고 바꾸는 방법을 익혀요', '함수와 모듈, 파일 읽기로 코드를 정리해요', '예외 처리와 클래스를 맛보고 단어장 퀴즈를 만들어요'],
    audience: ['프로그래밍을 처음 시작하는 분', '자동화나 데이터 분석, CTF 스크립트를 쓰고 싶은 분'],
    prerequisites: ['기본적인 컴퓨터 사용 능력'],
    tier: 0, minutes: 300,
  },
  'python-intermediate': {
    summary: '파이썬 기초 다음 단계로 작은 도구를 나눠 만들고 테스트로 확인해요.',
    keywords: ['Python', '모듈', 'dataclass', '제너레이터', '테스트'],
    outcomes: ['컴프리헨션과 언패킹으로 데이터를 짧고 읽기 쉽게 다룰 수 있어요', '기본값 인자와 클로저의 함정을 피해 함수를 만들 수 있어요', '코드를 모듈과 패키지로 나누고 가상환경에서 실행할 수 있어요', 'dataclass와 예외, with로 안전하게 객체와 자원을 다룰 수 있어요', '제너레이터로 큰 데이터를 한 줄씩 처리할 수 있어요', 'unittest로 테스트를 쓰고 실패 결과를 읽을 수 있어요'],
    audience: ['Python 기초를 마치고 다음 단계가 궁금한 분', '작은 도구나 프로젝트를 끝까지 만들어 보고 싶은 분'],
    prerequisites: ['이 사이트의 Python 기초 스터디 수준(함수, 리스트·딕셔너리, 예외 처리, 클래스 맛보기)'],
    tier: 2, minutes: 360,
  },
  sql: {
    summary: '동아리 활동 데이터를 예로 들어 필요한 기록을 안전하게 찾아요.',
    keywords: ['SQL', '데이터베이스', 'JOIN', '집계', '무결성'],
    outcomes: ['표와 행, 열의 개념을 이해해요', '조건을 걸어 필요한 행만 찾아요', 'JOIN으로 두 표를 연결해 읽어요', '요약 결과가 맞는지 직접 검증해요', '제약 조건으로 잘못된 기록이 들어오지 않게 막아요'],
    audience: ['데이터를 조회하고 정리하고 싶은 분', '백엔드나 데이터 분야에 관심 있는 분'],
    prerequisites: ['프로그래밍 경험은 없어도 돼요'],
    tier: 1, minutes: 150,
  },
  'sql-intermediate': {
    summary: 'SQL 기초 다음 단계로 서브쿼리, 윈도 함수, 재귀, 설계와 인덱스를 직접 실행하며 익히고 학기 출석 리포트를 만들어요.',
    keywords: ['서브쿼리', 'CTE', '윈도 함수', '재귀 쿼리', '인덱스'],
    outcomes: ['서브쿼리와 CTE로 긴 질문을 단계로 나눠 쓸 수 있어요', '조인에서 행이 곱해지는 문제와 NULL 함정을 찾아 피할 수 있어요', 'UNION, INTERSECT, FILTER로 집합과 조건부 집계를 쓸 수 있어요', '윈도 프레임과 LAG, 순위 함수로 추이와 연속 구간을 구할 수 있어요', '재귀 CTE로 트리와 날짜 시리즈를 만들고 무한 반복을 막을 수 있어요', 'EXPLAIN QUERY PLAN을 읽고 인덱스를 만들지 말지 근거 있게 정할 수 있어요'],
    audience: ['SQL 기초를 마치고 쿼리를 더 정확하게 쓰고 싶은 분', '리포트나 통계 쿼리를 직접 짜야 하는 분'],
    prerequisites: ['이 사이트의 SQL 기초 스터디 수준(SELECT, JOIN, GROUP BY, 기본 윈도 함수)'],
    tier: 2, minutes: 330,
  },
  app: {
    summary: '작은 앱의 화면을 설계하고 입력부터 저장까지 흐름을 그려요.',
    keywords: ['앱', 'UI', '상태', '네비게이션', '오프라인'],
    outcomes: ['사용자 행동을 기준으로 화면의 흐름을 나눠요', '입력과 처리 중, 오류 같은 상태를 설계해요', '서버 응답과 오류를 화면에 알맞게 보여줘요', '작은 앱을 휴대폰 화면과 키보드로 검증해요', '이동 후 상태 복원과 불확실한 요청 처리를 다뤄요'],
    audience: ['앱이나 서비스 화면을 직접 기획하고 싶은 분', '프런트엔드와 모바일 개발에 관심 있는 분'],
    prerequisites: ['웹이나 앱을 사용해 본 경험이면 충분해요'],
    tier: 1, minutes: 150,
  },
  'app-intermediate': {
    summary: '화면을 얹기 전에 신청 앱의 구조와 규칙을 만들고 테스트해요.',
    keywords: ['상태 기계', '페이지 나누기', '캐시', '오프라인 큐', '세션'],
    outcomes: ['화면과 상태, 데이터 접근을 나누고 허용된 상태 전이를 표현할 수 있어요', '커서로 목록을 불러오고 중복 항목과 부분 오류를 처리할 수 있어요', '캐시와 오프라인 큐를 사용해 연결이 끊긴 상황을 처리할 수 있어요', '토큰 갱신과 로그아웃, 알림에서의 화면 이동을 설계할 수 있어요', '가짜 서버와 시계로 신청·동기화 시나리오를 재현하고 테스트할 수 있어요'],
    audience: ['앱 기초 과정을 마치고 다음 단계가 궁금한 분', '동아리 앱에서 서버 호출과 화면 상태를 다뤄 보고 싶은 분'],
    prerequisites: ['이 사이트의 앱 기초 스터디 수준', 'JavaScript 함수와 객체, Promise의 기본'],
    tier: 2, minutes: 360,
  },
  android: {
    summary: 'Android Studio를 설치하고 Compose로 만든 작은 앱을 에뮬레이터와 내 폰에서 실행해요.',
    keywords: ['Android Studio', 'Kotlin', 'Jetpack Compose', '에뮬레이터', 'Logcat'],
    outcomes: ['Android Studio를 설치하고 첫 프로젝트를 만들어요', '에뮬레이터와 실제 폰에서 앱을 실행해요', 'Compose로 화면을 그리고 상태로 움직이게 해요', '목록과 화면 이동이 있는 작은 앱을 만들어요', '빌드 오류와 크래시를 Logcat으로 읽고 고쳐요', '친구에게 줄 수 있는 APK 파일을 만들어요'],
    audience: ['앱을 처음 만들어 보는 분', '내가 만든 앱을 내 폰에서 돌려 보고 싶은 분', '웹 말고 모바일 개발이 궁금한 분'],
    prerequisites: ['프로그래밍을 처음 배우는 분도 괜찮지만 변수와 함수를 본 적이 있으면 편해요', '8 GB 이상의 메모리와 20 GB 이상의 빈 디스크가 있는 컴퓨터'],
    tier: 0, minutes: 360,
  },
  git: {
    summary: '내 작업을 기록하고 팀의 변경을 안전하게 합치는 기본 순서를 익혀요.',
    keywords: ['Git', '브랜치', '코드 리뷰', '충돌 해결', '배포'],
    outcomes: ['변경을 기록하고 브랜치로 작업을 나눠요', '리뷰하기 좋은 크기로 변경을 만들어요', '충돌 표시를 넘어 서로의 의도를 합쳐요', '기록에서 문제의 원인을 찾고 실수에서 돌아와요', '검사한 버전과 배포할 버전을 연결하고 작업을 동료에게 넘겨요'],
    audience: ['팀 프로젝트를 시작하는 분', '협업 개발의 기본 흐름이 낯선 분'],
    prerequisites: ['터미널에서 명령어를 입력해 본 경험'],
    tier: 1, minutes: 270,
  },
  'git-intermediate': {
    summary: 'Git의 객체와 이름표를 이해하고, 복구와 협업에 필요한 명령을 연습해요.',
    keywords: ['Git 객체', 'reflog', 'rebase', '원격 저장소', 'CI'],
    outcomes: ['Git 객체와 브랜치·HEAD의 연결을 설명할 수 있어요', 'reflog와 ORIG_HEAD를 사용해 로컬 작업을 복구할 수 있어요', 'cherry-pick과 rebase로 필요한 커밋만 안전하게 옮길 수 있어요', 'stash와 원격 추적 브랜치의 상태를 읽을 수 있어요', '팀의 병합 방식과 Git 자동화 규칙을 선택할 수 있어요', '비밀 값과 히스토리 사고에 올바른 순서로 대응할 수 있어요'],
    audience: ['Git 기초 명령을 익히고 팀 프로젝트를 시작하는 분', '브랜치와 병합 사고를 직접 복구해 보고 싶은 분'],
    prerequisites: ['Git 기초의 add, commit, branch, merge, push 사용 경험'],
    tier: 2, minutes: 360,
  },
  prompt: {
    summary: 'AI에게 작업을 맡길 때 필요한 맥락과 확인 기준을 써 봐요.',
    keywords: ['프롬프트', 'AI', '검증', '개인정보', '평가'],
    outcomes: ['요청을 작게 쪼개 분명하게 써요', '맥락과 출력 형식을 함께 줘요', '결과를 그대로 믿지 않고 확인해요', '개인정보와 비밀을 안전하게 다뤄요', '평가표를 만들어 결과를 반복해서 비교해요'],
    audience: ['AI를 학습이나 작업에 쓰고 싶은 분', 'AI 결과를 어떻게 믿어야 할지 고민하는 분'],
    prerequisites: ['AI 챗봇을 써 본 경험이면 충분해요'],
    tier: 0, minutes: 270,
  },
  'cs-basics': {
    summary: '비트와 16진수부터 정수 표현, 엔디언, 인코딩, 메모리와 운영체제까지 보안과 C의 바탕이 되는 컴퓨터 기초를 다져요.',
    keywords: ['2진수·16진수', '비트 연산', '2의 보수', '엔디언', '인코딩'],
    outcomes: ['2진수, 10진수, 16진수를 서로 바꿔요', '비트 연산과 마스크로 원하는 비트만 켜고 꺼요', '2의 보수로 음수와 오버플로를 설명해요', '리틀 엔디언 메모리 덤프에서 정수를 읽어요', 'ASCII, UTF-8, URL 인코딩, Base64를 알아보고 풀어요', '프로세스, 파일, 권한처럼 운영체제가 하는 일을 설명해요'],
    audience: ['보안·CTF나 C를 시작하기 전에 기초를 다지고 싶은 분', '16진수 덤프와 인코딩이 낯선 분'],
    prerequisites: ['프로그래밍 경험은 없어도 돼요', '사칙연산과 거듭제곱 정도의 수학'],
    tier: 0, minutes: 300,
  },
  'linux-basics': {
    summary: '셸과 파일, 권한, 파이프, 프로세스, 환경 변수까지 리눅스에서 일하는 기본기를 직접 쳐 보며 익혀요.',
    keywords: ['셸', '파일 권한', '파이프', '프로세스', 'SSH'],
    outcomes: ['WSL2, UTM, VirtualBox, Docker 중 하나로 실습 환경을 만들어요', '경로를 이해하고 파일과 디렉터리를 안전하게 다뤄요', 'rwx와 chmod로 권한을 읽고 바꾸며 setuid의 뜻을 알아요', '리다이렉션과 파이프로 명령을 이어요', 'grep, find, sort, uniq, cut으로 로그를 집계해요', '프로세스와 시그널, PATH와 환경 변수가 움직이는 방식을 설명해요'],
    audience: ['리눅스 터미널을 처음 써 보는 분', '보안 실습이나 서버 작업을 앞둔 분'],
    prerequisites: ['컴퓨터에 프로그램을 설치해 본 경험'],
    tier: 0, minutes: 330,
  },
  security: {
    summary: 'HTTP와 세션을 이해하고 안전한 접근 통제와 로그 점검을 연습해요.',
    keywords: ['웹 보안', '세션', '접근 통제', '로그', '디지털 포렌식'],
    outcomes: ['허가된 범위 안에서만 점검하는 학습 원칙을 익혀요', '웹 요청과 세션이 오가는 방식을 읽어요', '접근 권한이 제대로 적용되는지 확인해요', '로그와 변경 기록으로 이상 징후를 점검해요', '암호, 해시, 서명의 역할을 구별해요', '웹, 앱, 포렌식, Misc 분야를 맛보고 다음 과정을 고르는 기준을 얻어요'],
    audience: ['보안과 CTF를 처음 시작하는 분', '서비스를 만들며 안전한 방법을 알고 싶은 분'],
    prerequisites: ['웹 사이트를 사용해 본 경험', '인터넷 주소와 로그인 정도의 개념'],
    tier: 1, minutes: 390,
  },
  network: {
    summary: '패킷을 직접 만들어 보며 계층, DNS, TCP, TLS를 이해하고 방화벽 기록과 캡처를 읽어요.',
    keywords: ['TCP/IP', 'DNS', 'TLS', '방화벽', '패킷'],
    outcomes: ['계층별 주소(MAC, IP, 포트)와 캡슐화를 설명할 수 있어요', 'CIDR을 계산하고 라우팅 표와 traceroute 출력을 읽을 수 있어요', 'TCP 헤더와 연결 상태, UDP와의 차이를 코드로 확인할 수 있어요', 'DNS 질의 패킷을 만들고 로그에서 이상 징후를 찾을 수 있어요', 'HTTP와 TLS가 중간 관찰자에게 가리는 것과 드러내는 것을 구분할 수 있어요', '스니핑, ARP 위조, 포트 노출, 서비스 거부의 흔적과 방어를 정리하고 방화벽 기록을 요약할 수 있어요'],
    audience: ['보안 기초를 마치고 네트워크 기록을 읽고 싶은 분', 'CTF 네트워크·포렌식 문제의 바탕을 다지고 싶은 분'],
    prerequisites: ['보안 기초 과정의 네트워크 기록과 연결 상태 읽기', 'Python 기초 문법'],
    tier: 2, minutes: 330,
  },
  'secure-coding': {
    summary: '웹 해킹에서 본 취약점이 내 코드에서 생기지 않게 쓰고, 테스트하고, 리뷰하는 습관을 익혀요.',
    keywords: ['입력 검증', 'SQL 인젝션', '출력 인코딩', '세션', '접근 제어'],
    outcomes: ['신뢰 경계에서 허용 목록으로 입력을 검증해요', '바인딩과 인자 목록으로 SQL과 명령 인젝션을 막아요', '출력 위치마다 알맞은 인코딩을 골라요', '비밀번호 저장과 세션 수명을 안전하게 구현해요', '객체 단위 권한 검사와 거부 기본 정책을 코드로 옮겨요', '경로, 업로드, 비밀, 오류 처리의 허술한 곳을 고치고 코드 리뷰 체크리스트로 점검해요'],
    audience: ['웹 해킹을 배우고 이제 안전한 코드를 쓰고 싶은 분', '동아리 프로젝트의 코드 리뷰를 맡게 된 분'],
    prerequisites: ['보안 기초 과정의 웹 요청과 세션', '파이썬 함수와 테스트의 기본'],
    tier: 2, minutes: 300,
  },
  crypto: {
    summary: '해시와 HMAC, 비밀번호 저장, 암호 운용 모드, 공개키를 직접 실행하며 올바르게 쓰는 법과 깨지는 이유를 익혀요.',
    keywords: ['해시', 'HMAC', '비밀번호 저장', '블록 암호 모드', '공개키'],
    outcomes: ['암호가 지키는 기밀성·무결성·인증을 구별하고 도구를 질문으로 골라요', '해시의 성질과 생일 한계를 실험으로 확인할 수 있어요', '솔트와 느린 해시로 비밀번호를 저장하고 검증할 수 있어요', 'HMAC으로 메시지를 인증하고 토큰을 검증 순서에 맞게 처리할 수 있어요', 'ECB, CBC, CTR 모드의 약점과 nonce 재사용의 결과를 설명할 수 있어요', '디피-헬먼, RSA, 서명, 인증서 사슬의 역할과 흔한 실수를 짚어낼 수 있어요'],
    audience: ['보안 기초를 마치고 CTF 암호학 분야를 시작하려는 분', '서비스에 로그인이나 토큰을 직접 구현해야 하는 분'],
    prerequisites: ['보안 기초 과정(암호·해시·서명의 역할 구별)', '파이썬 기본 문법(함수, 반복문, 문자열과 바이트)'],
    tier: 2, minutes: 330,
  },
  'web-hacking': {
    summary: 'HTTP 요청을 직접 읽고 대표적인 웹 취약점을 공격자 시선으로 점검한 뒤 고쳐요.',
    keywords: ['HTTP', 'JWT', 'IDOR', 'SQL 인젝션', 'XSS'],
    outcomes: ['프록시로 HTTP 요청과 응답을 읽어요', '인증, 세션, JWT가 잘못 쓰이는 사례를 점검해요', 'IDOR와 권한 상승 같은 접근 제어 결함을 찾아요', 'SQL과 명령 주입, XSS와 CSP를 이해해요', 'SSRF, 업로드, CSRF, CORS 문제를 구별해요', '방어 점검과 취약점 보고서, Burp Suite 사용법을 익혀요'],
    audience: ['웹 해킹 CTF 문제를 풀고 싶은 분', '웹 서비스를 개발하며 취약점을 직접 알고 싶은 분'],
    prerequisites: ['보안 기초 과정의 웹 요청과 세션', 'HTML과 JavaScript의 기본'],
    tier: 2, minutes: 270,
  },
  'app-hacking': {
    summary: '안드로이드 앱 구조와 디컴파일 결과를 읽고 저장소와 네트워크 설정을 점검해요.',
    keywords: ['APK', 'AndroidManifest', '디컴파일', '인증서 피닝', '난독화'],
    outcomes: ['APK 구조와 AndroidManifest를 읽어요', '디컴파일 결과로 앱의 동작을 정적으로 분석해요', '로컬 저장소에 남는 민감한 정보를 점검해요', '네트워크 보안 설정과 인증서 피닝, TLS를 이해해요', '로그캣과 후킹으로 동적 분석을 해 봐요', '난독화된 문자열을 복원하고 iOS 점검 체크리스트를 살펴봐요'],
    audience: ['모바일 앱 보안에 관심 있는 분', '앱 해킹 CTF 문제를 풀고 싶은 분'],
    prerequisites: ['보안 기초 과정의 앱 해킹 기초', '리버싱 과정의 정적 분석 개념'],
    tier: 3, minutes: 240,
  },
  'system-hacking': {
    summary: '리눅스와 윈도의 권한 모델을 이해하고 권한 경계를 깨는 설정 오류를 찾아 고쳐요.',
    keywords: ['권한', '설정 오류', '하드닝', '서비스', '패치 관리'],
    outcomes: ['리눅스 권한 모델을 이해해요', '권한 경계를 깨는 설정 오류를 찾아요', '서비스와 예약 작업을 점검해요', '윈도 권한 모델을 리눅스와 비교해요', '커널과 패치 관리의 중요성을 알아요', '탐지와 로그, 하드닝 체크리스트로 보고서를 정리해요'],
    audience: ['시스템 보안과 서버 운영에 관심 있는 분', '권한 문제를 CTF에서 풀고 싶은 분'],
    prerequisites: ['보안 기초 과정의 접근 권한 확인', '리눅스 터미널 기본 명령어'],
    tier: 3, minutes: 240,
  },
  pwnable: {
    summary: '프로세스 메모리 구조와 메모리 안전성 버그, 완화 기법, 디스어셈블리 읽기를 다뤄요.',
    keywords: ['메모리', '스택', '호출 규약', '완화 기법', '크래시 분석'],
    outcomes: ['프로세스 메모리 구조를 그림으로 그려 설명해요', '스택 프레임과 호출 규약을 읽어요', '메모리 안전성 버그의 종류를 구별해요', '완화 기법이 어떤 공격을 막는지 이해해요', '크래시를 분석하고 안전한 코드로 고쳐요', 'CTF 문제에 접근하는 순서를 익혀요'],
    audience: ['포너블 CTF에 도전하고 싶은 분', '메모리 버그가 왜 위험한지 알고 싶은 분'],
    prerequisites: ['C 기초 과정의 포인터와 구조체', '리버싱 과정의 어셈블리 읽기'],
    tier: 4, minutes: 240,
  },
  reversing: {
    summary: '어셈블리 읽기와 Ghidra, IDA 정적 분석, 동적 분석으로 크랙미를 푸는 법을 익혀요.',
    keywords: ['x86-64', 'Ghidra', 'IDA Free', 'gdb', '크랙미'],
    outcomes: ['허용되는 리버싱의 범위를 알아요', 'x86-64 어셈블리의 기본을 읽어요', 'Ghidra와 IDA Free로 같은 프로그램을 정적으로 분석해요', '실행하면서 값을 확인하는 동적 분석을 해 봐요', '크랙미 풀이를 소스에서 키까지 따라가요', 'CTF에서 자주 만나는 패턴과 풀이 체크리스트를 정리해요'],
    audience: ['리버싱 CTF를 시작하는 분', '프로그램이 내부에서 어떻게 동작하는지 궁금한 분'],
    prerequisites: ['C 기초 과정의 포인터와 구조체', '이진수와 16진수의 기본'],
    tier: 3, minutes: 240,
  },
  'log-analysis': {
    summary: '웹과 인증 로그를 명령줄과 Python으로 집계해 공격 흔적을 찾고 탐지 규칙을 만들어요.',
    keywords: ['로그', '타임라인', '탐지 규칙', '명령줄', 'Python'],
    outcomes: ['로그의 목적과 다루는 윤리를 알아요', '로그 형식을 읽고 필요한 필드를 뽑아요', '명령줄 도구로 로그를 집계해요', '시간대와 정렬을 맞춰 사건의 타임라인을 만들어요', '인증 공격과 웹 공격의 흔적을 구별해요', 'Python으로 이상치를 찾고 탐지 규칙과 사건 정리를 써요'],
    audience: ['보안 관제와 침해 대응에 관심 있는 분', '로그를 읽는 습관을 들이고 싶은 분'],
    prerequisites: ['보안 기초 과정의 로그와 변경 점검', '터미널 기본 명령어'],
    tier: 2, minutes: 240,
  },
  forensics: {
    summary: '파일 시그니처, 메타데이터, 타임라인, 패킷, 스테가노그래피로 증거를 복원해요.',
    keywords: ['증거 무결성', '파일 시그니처', '메타데이터', 'Wireshark', '스테가노그래피'],
    outcomes: ['증거 무결성을 지키는 포렌식 원칙을 익혀요', '파일 시그니처로 파일을 식별하고 카빙해요', 'EXIF와 문서 속성에서 메타데이터를 읽어요', '파일 시스템 타임라인을 만들어요', 'OS와 브라우저 아티팩트, 메모리 포렌식 개념을 알아요', 'Wireshark와 tshark로 패킷을 분석하고 숨겨진 메시지를 꺼내요'],
    audience: ['포렌식 CTF를 풀고 싶은 분', '증거를 정리해 보고서로 쓰는 법을 배우고 싶은 분'],
    prerequisites: ['보안 기초 과정의 디지털 포렌식 개요', '파일과 폴더, 이진 데이터에 대한 기본 이해'],
    tier: 2, minutes: 270,
  },
  misc: {
    summary: '인코딩과 고전 암호, 파일 형식, Python 자동화로 MISC 문제를 푸는 전략을 익혀요.',
    keywords: ['인코딩', '고전 암호', '파일 형식', '정규식', 'Python 자동화'],
    outcomes: ['MISC 문제를 대하는 순서를 익혀요', '인코딩을 알아보고 되돌려요', '인코딩, 암호, 해시를 구별하고 고전 암호를 풀어요', '매직 바이트와 압축 중첩 같은 파일 형식을 읽어요', 'Python으로 반복 작업을 자동화해요', '정규식과 작은 VM, 난해한 언어를 읽는 법을 익혀요'],
    audience: ['CTF에서 분야가 애매한 문제를 풀고 싶은 분', '퍼즐 같은 문제를 좋아하는 분'],
    prerequisites: ['보안 기초 과정의 Misc와 파일 형식 읽기', 'Python 기초 문법'],
    tier: 2, minutes: 240,
  },
  cpp: {
    summary: 'C 기초 다음에 C++를 설치부터 시작해, 클래스와 표준 라이브러리, 예외로 안전하게 짜는 방법을 작은 프로그램까지 끝까지 익혀요.',
    keywords: ['C++17', '클래스', 'STL', '람다', 'RAII'],
    outcomes: ['g++로 C++17 프로그램을 컴파일해서 실행하고 컴파일 에러를 읽을 수 있어요', 'cin과 getline의 차이를 알고 입력 실패와 버퍼에 남은 줄바꿈을 다룰 수 있어요', '참조와 const 참조로 값을 넘기고, 오버로딩과 참조 반환의 함정을 피할 수 있어요', '생성자와 소멸자로 객체의 수명을 설계하고 복사가 일어나는 곳을 구분할 수 있어요', 'string, vector, map과 반복자, 알고리즘, 람다로 자료를 정리할 수 있어요', 'RAII와 unique_ptr, 예외로 누수 없는 프로그램을 만들고 새니타이저로 검사할 수 있어요'],
    audience: ['C 기초 스터디를 마치고 C++로 넘어가고 싶은 분', '알고리즘 문제나 게임 · 시스템 개발에서 C++를 쓰게 될 분', '자바나 파이썬과 달리 객체의 수명을 직접 다루는 방식이 궁금한 분'],
    prerequisites: ['이 사이트의 C 기초 스터디 수준 (변수, 조건문, 반복문, 함수, 배열, 포인터, 구조체)'],
    tier: 1, minutes: 420,
  },
  'crypto-math': {
    summary: '나머지 계산에서 RSA, 이산 로그, 타원 곡선, 확률까지 암호를 떠받치는 수학을 숫자로 확인하고 약점을 점검해요.',
    keywords: ['모듈러 산술', '확장 유클리드', '밀러-라빈', 'RSA 유도', '타원 곡선'],
    outcomes: ['합동과 모듈러 역원을 계산하고 역원이 있을 조건을 설명할 수 있어요', '확장 유클리드와 중국인의 나머지 정리, 빠른 거듭제곱을 직접 구현해 내장 함수와 대조할 수 있어요', '밀러-라빈 검사로 소수를 판정하고 RSA 키를 만들며 복호화가 맞는 이유를 설명할 수 있어요', '작은 e, 공통 모듈러스, 겹치는 소수, 작은 d, 가까운 소수 같은 RSA 설정 실수가 깨지는 이유를 짚을 수 있어요', '군, 이산 로그, 안전 소수, 타원 곡선 점 덧셈을 계산하고 매개변수와 입력 검증이 필요한 이유를 설명할 수 있어요', '생일 한계와 엔트로피로 해시 길이, 비밀번호, 토큰 길이를 숫자로 따질 수 있어요'],
    audience: ['암호학 기초를 마치고 RSA와 타원 곡선을 수학으로 이해하고 싶은 분', 'CTF 암호학 문제를 풀이 과정까지 이해하며 풀고 싶은 분'],
    prerequisites: ['암호학 기초 과정(RSA, 디피-헬먼, 해시)', '파이썬 기본 문법(함수, 반복문, 딕셔너리)'],
    tier: 2, minutes: 400,
  },
  'algo-basics': {
    summary: '단계를 세고 시간을 재며 정렬, 탐색, 스택·큐, 해시를 익히고 내 풀이를 스스로 검증해요.',
    keywords: ['시간 복잡도', '정렬', '이분 탐색', '스택과 큐', '해시'],
    outcomes: ['문제 제한으로 필요한 시간 복잡도를 계산하고 단계 수로 확인할 수 있어요', '리스트와 문자열의 비용, 복사와 별칭의 함정을 피해 구현할 수 있어요', '안정 정렬과 정렬 기준을 골라 정렬 후 그리디로 풀 수 있어요', '이분 탐색의 경계와 하한·상한을 틀리지 않고 쓸 수 있어요', '재귀의 호출과 한도를 이해하고 스택, 큐, 해시로 알맞게 풀 수 있어요', '로컬 채점기와 스트레스 테스트로 틀린 풀이의 반례를 찾을 수 있어요'],
    audience: ['Python 기초를 마치고 알고리즘 문제를 풀어 보려는 분', '풀이는 맞는 것 같은데 시간 초과나 오답이 나서 원인을 찾고 싶은 분', 'C++로 문제를 풀지만 기본기를 다시 다지고 싶은 분'],
    prerequisites: ['이 사이트의 Python 기초 스터디 수준(반복문, 함수, 리스트, 딕셔너리)', 'C++ 예제는 읽기만 해도 돼요'],
    tier: 1, minutes: 420,
  },
  'algo-intermediate': {
    summary: '문제의 모양을 알아보고 그래프, DP, 구간 기법으로 풀며 내 풀이를 스스로 검증해요.',
    keywords: ['그래프 탐색', '최단 경로', '동적 계획법', '누적 합', '비트마스크'],
    outcomes: ['격자와 지도를 그래프로 읽고 BFS와 DFS로 최단 칸 수와 덩어리 수를 구할 수 있어요', '비용 조건에 따라 다익스트라, 벨만–포드, 플로이드–워셜 중에서 알맞은 최단 경로 알고리즘을 고를 수 있어요', '유니온 파인드로 크루스칼과 연결 판정을 구현하고 트리에서 LCA와 위상 정렬을 쓸 수 있어요', '상태와 점화식을 정해 배낭, LIS, LCS 같은 DP 문제를 풀 수 있어요', '누적 합, 두 포인터, 슬라이딩 윈도우를 조건에 맞게 골라 구간 문제를 O(n)으로 풀 수 있어요', '답에 대한 이분 탐색과 비트마스크를 쓰고, 스트레스 테스트로 내 풀이의 반례를 찾을 수 있어요'],
    audience: ['알고리즘 기초를 마치고 본격적인 문제 풀이로 넘어가려는 분', '코딩 테스트에서 그래프와 DP 유형이 막히는 분'],
    prerequisites: ['알고리즘 기초(복잡도, 정렬, 이분 탐색, 재귀, 스택·큐, 해시)', '파이썬으로 함수와 딕셔너리를 쓸 수 있어요'],
    tier: 2, minutes: 560,
  },
  'algo-math': {
    summary: '알고리즘 기초 다음에, 풀이가 왜 맞고 왜 빠른지를 증명하는 도구를 익히고 증명마다 코드로 시험해 보는 습관을 들여요.',
    keywords: ['루프 불변식', '교환 논증', '점화식', '상각 분석', '기댓값'],
    outcomes: ['귀납법과 루프 불변식으로 반복문과 재귀의 맞음과 끝남을 증명할 수 있어요', '그리디가 맞는지 교환 논증으로 확인하고, 정렬 기준의 추이성까지 따져 볼 수 있어요', '정의의 상수 c와 n₀로 점근 표기를 증명하고 점화식을 재귀 나무와 마스터 정리로 풀 수 있어요', '동적 배열과 스택의 상각 비용을 합산, 회계, 포텐셜 방법으로 분석할 수 있어요', '포함-배제와 비둘기집으로 세고, 지시 변수와 선형성으로 기댓값을 계산할 수 있어요', '검사 코드가 덮는 범위와 증명이 덮는 범위를 구분해서 노트에 적을 수 있어요'],
    audience: ['알고리즘 기초를 마치고 풀이가 왜 맞는지 설명할 수 있게 되고 싶은 분', '문제를 풀 때 예제는 맞는데 제출하면 틀리는 일이 잦은 분', '알고리즘 수업의 증명 과제가 막막한 분'],
    prerequisites: ['알고리즘 기초 스터디 완료', '파이썬 반복문과 함수, 리스트를 쓸 수 있음'],
    tier: 3, minutes: 420,
  },
  'python-advanced': {
    summary: '파이썬 중급 다음에, 속성·데코레이터·클래스 생성·제너레이터·asyncio와 동시성, CPython 동작 원리를 파고들어 작업 실행기까지 만들어요.',
    keywords: ['디스크립터', '데코레이터', '메타클래스', 'asyncio', 'GIL'],
    outcomes: ['속성을 찾는 순서와 디스크립터로 값 검사를 재사용하는 부품을 만들 수 있어요', '인자를 받는 데코레이터, 클래스 데코레이터, 캐시의 함정을 구분해서 쓸 수 있어요', '__init_subclass__와 메타클래스가 필요한 때와 필요 없는 때를 판단할 수 있어요', 'send/throw/yield from과 contextlib으로 제너레이터를 코루틴처럼 다룰 수 있어요', 'asyncio의 태스크, 취소, 제한 시간을 쓰고 스레드·프로세스와 재서 비교해 고를 수 있어요', '바이트코드, 참조 횟수, gc를 읽고 timeit, cProfile, tracemalloc으로 병목을 찾을 수 있어요'],
    audience: ['파이썬 중급을 마치고 언어의 동작 원리가 궁금한 분', '동시성이나 성능 문제를 재어서 풀고 싶은 분', '라이브러리나 프레임워크의 내부 코드를 읽고 싶은 분'],
    prerequisites: ['이 사이트의 파이썬 중급 스터디 수준 (함수, 클래스, 제너레이터, 모듈, 예외, unittest)'],
    tier: 3, minutes: 480,
  },
}

export interface PathMeta { summary: string; tier: Tier }
/** Keyed by ROADMAP_TRACKS id. The title comes from the track itself. */
export const PATHS: Record<string, PathMeta> = {
  security: { summary: '보안 기초에서 시작해 웹, 앱, 시스템, 리버싱, 포너블까지 분야별로 깊게 들어가는 과정이에요.', tier: 2 },
  dev: { summary: 'C, 웹, 앱, Python, SQL, Java로 코드를 쓰고 앱과 데이터를 만드는 개발 과정이에요.', tier: 1 },
  algorithm: { summary: '정렬과 탐색, 자료구조를 익힌 뒤 그래프와 동적 계획법으로 문제를 풀거나 수학으로 풀이를 증명하는 과정이에요.', tier: 1 },
  hardware: { summary: '회로를 직접 꾸미고 코드로 움직여 보는 하드웨어 입문 과정이에요.', tier: 1 },
  ai: { summary: 'AI에게 일을 맡기고 결과를 확인하는 방법을 익히는 과정이에요.', tier: 0 },
  tools: { summary: '컴퓨터와 리눅스 기초, Git 협업처럼 어느 분야로 가든 먼저 갖춰 두면 좋은 기본기를 익히는 과정이에요.', tier: 0 },
}

export interface PathDef { id: string; title: string; note: string; courses: string[]; meta: PathMeta }

/** The units of a track in learning order: a unit comes after the units that ROADMAP_EDGES says to take first (inside the track); among the units that may come next the lower tier goes first, then the track's listed order. */
export function orderedCourses(trackCourses: string[]): string[] {
  const left = [...trackCourses]
  const out: string[] = []
  while (left.length) {
    const ready = left.filter((id) => ROADMAP_EDGES.every(([from, to]) => to !== id || !left.includes(from)))
    const next = (ready.length ? ready : left).reduce((best, id) => (UNITS[id].tier < UNITS[best].tier ? id : best))
    out.push(...left.splice(left.indexOf(next), 1))
  }
  return out
}

export const PATH_LIST: PathDef[] = ROADMAP_TRACKS.map((track) => ({ id: track.id, title: track.title, note: track.note, courses: orderedCourses(track.courses), meta: PATHS[track.id] }))
export const findPath = (id: string | undefined) => PATH_LIST.find((path) => path.id === id)
export const pathOfUnit = (unitId: string) => PATH_LIST.find((path) => path.courses.includes(unitId))
