// The one file the club edits to change the /study roadmap map. It holds the two things no other data file knows:
//   1. ROADMAP_TRACKS: how the courses are grouped on the map (the page list below the map keeps its own sections).
//   2. ROADMAP_EDGES: the recommended order, "take FROM before TO". studies.ts and studyOutline.ts have no prerequisite data.
// Everything else on the map (titles, subtitles, chapters, progress) is read from studies.ts, studyOutline.ts and the member's
// study_course_progress rows. Only study courses are linked here: CTF and algorithm rooms are deliberately not part of the map.
// roadmapModel.test (tests/studyRoadmap.test.mjs) fails when a course is missing from the tracks or an edge names an unknown course.

export interface RoadmapTrack {
  id: string
  title: string
  note: string
  /** Course ids (studies.ts). Order = clockwise order of the branches on the map. */
  courses: string[]
}

/** Clockwise order on the map; the first track is centred at ROADMAP_FIRST_TRACK_ANGLE degrees (0 = right, 90 = down). */
export const ROADMAP_TRACKS: RoadmapTrack[] = [
  { id: 'security', title: '보안', note: '기초를 익힌 뒤 분야별로 깊게 간다', courses: ['security', 'network', 'secure-coding', 'crypto', 'misc', 'log-analysis', 'forensics', 'system-hacking', 'app-hacking', 'web-hacking', 'reversing', 'pwnable'] },
  { id: 'dev', title: '개발', note: '코드를 쓰고 앱과 데이터를 만든다', courses: ['c', 'c-intermediate', 'web', 'web-intermediate', 'python', 'python-intermediate', 'android', 'app', 'app-intermediate', 'sql', 'sql-intermediate', 'java', 'java-intermediate'] },
  { id: 'hardware', title: '하드웨어', note: '회로를 직접 만지고 코드로 움직인다', courses: ['arduino'] },
  { id: 'ai', title: 'AI', note: 'AI에게 일을 맡기는 법', courses: ['prompt'] },
  { id: 'tools', title: '기초·도구', note: '컴퓨터와 리눅스 기초, 함께 일하는 도구', courses: ['git', 'git-intermediate', 'linux-basics', 'cs-basics'] },
]
export const ROADMAP_FIRST_TRACK_ANGLE = 10

/** [from, to, why]. An edge inside one track is drawn solid, an edge between tracks dashed. The reasons cite chapters of studyOutline.ts. */
export const ROADMAP_EDGES: ReadonlyArray<readonly [string, string, string]> = [
  ['c', 'c-intermediate', 'C 기초 7장 포인터가 C 중급 1장 포인터 다시 보기와 2장 동적 메모리의 바탕'],
  ['web', 'web-intermediate', '웹 기초 3장 JavaScript — 동작에서 익힌 함수와 이벤트를 웹 중급 2장 비동기 실행 제대로 이해하기에서 확장'],
  ['python', 'python-intermediate', 'Python 기초 6장 함수와 7장 모듈과 파일을 Python 중급 2장 함수 더 깊이와 3장 모듈과 패키지에서 확장'],
  ['sql', 'sql-intermediate', 'SQL 기초 3장 두 표 연결하기와 5장 요약 결과 검증하기가 SQL 중급 2장 조인 더 깊이와 4장 윈도 함수 더 깊이의 바탕'],
  ['java', 'java-intermediate', 'Java 기초 5장 배열과 ArrayList, 8장 상속과 인터페이스를 Java 중급 1장 컬렉션과 3장 인터페이스와 추상화에서 확장'],
  ['git', 'git-intermediate', 'Git 기초 4장 실수에서 돌아오기와 9장 기록에서 원인 찾기를 Git 중급 2장 되돌리기의 안전망과 3장 히스토리 다듬기에서 확장'],
  ['android', 'app-intermediate', 'Android 첫걸음 5장 상태와 입력, 6장 목록과 화면 이동을 앱 중급 2장 상태 기계와 3장 목록 다루기에 연결'],
  ['app', 'app-intermediate', '앱 기초 2장 상태와 입력, 6장 불확실한 요청 처리를 앱 중급 2장 상태 기계와 4장 캐시와 오프라인에서 확장'],
  ['security', 'network', '보안 기초 10장 네트워크 기록과 연결 상태 읽기를 네트워크와 보안 2장 IP와 라우팅, 3장 TCP와 UDP에서 확장'],
  ['security', 'secure-coding', '보안 기초 2장 웹 요청과 세션, 3장 접근 권한 확인을 시큐어 코딩 4장 인증과 세션, 5장 권한 검사에 연결'],
  ['security', 'crypto', '보안 기초 12장 암호·해시·서명의 역할 구별을 암호학 기초 3장 해시와 7장 공개키에서 확장'],
  ['cs-basics', 'crypto', '컴퓨터 기초 3장 비트 연산과 마스크와 6장 문자 인코딩이 암호학 기초 2장 고전 암호와 깨는 법의 바탕'],
  ['cs-basics', 'security', '컴퓨터 기초 6장 인코딩·Base64와 3장 XOR이 보안 기초 12장 암호 기초의 바탕'],
  ['linux-basics', 'security', '리눅스 기초 5장 파이프와 6장 텍스트 도구가 보안 기초 9장 로그 분석을 손으로 해 보는 밑바탕'],
  ['cs-basics', 'c', '컴퓨터 기초 7장 메모리와 포인터 개념이 C 기초 7장 포인터를 읽는 바탕'],
  ['security', 'web-hacking', '보안 기초 2장 웹 요청과 세션, 3장 접근 권한 확인이 웹 해킹 2~4장의 바탕'],
  ['web', 'web-hacking', '웹 기초에서 만든 요청과 응답을 웹 해킹 2장 HTTP 심화에서 이어서 읽는다'],
  ['security', 'app-hacking', '보안 기초 8장 앱 해킹 기초와 권한·저장소 점검이 앱 해킹 4장 로컬 저장소의 입문'],
  ['reversing', 'app-hacking', '앱 해킹 3장 디컴파일 읽기와 7장 난독화 복원은 리버싱의 어셈블리·정적 분석 위에 선다'],
  ['security', 'system-hacking', '보안 기초 3장 접근 권한 확인이 시스템 해킹 2~3장 권한 모델의 입문'],
  ['security', 'log-analysis', '보안 기초 4장 로그와 변경 점검, 9장 로그 분석이 로그 분석 2·4장의 입문'],
  ['security', 'forensics', '보안 기초 11장 디지털 포렌식의 해시와 증거 순서가 포렌식 1장의 입문'],
  ['security', 'misc', '보안 기초 13장 Misc와 파일 형식·인코딩 읽기가 MISC 2·4장의 입문'],
  ['c', 'reversing', 'C 기초 7장 포인터와 8장 구조체가 리버싱 2장 어셈블리 읽기의 바탕'],
  ['reversing', 'pwnable', '리버싱 8장이 익스플로잇은 포너블에서 이어진다고 안내한다'],
]
