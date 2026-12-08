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
  { id: 'security', title: '보안', note: '기초를 익힌 뒤 분야별로 깊게 간다', courses: ['misc', 'security', 'log-analysis', 'forensics', 'system-hacking', 'pwnable', 'reversing', 'app-hacking', 'web-hacking'] },
  { id: 'dev', title: '개발', note: '코드를 쓰고 앱과 데이터를 만든다', courses: ['web', 'app', 'c', 'python', 'sql', 'java'] },
  { id: 'hardware', title: '하드웨어', note: '회로를 직접 만지고 코드로 움직인다', courses: ['arduino'] },
  { id: 'ai', title: 'AI', note: 'AI에게 일을 맡기는 법', courses: ['prompt'] },
  { id: 'tools', title: '협업·도구', note: '함께 일하는 기본 도구', courses: ['git'] },
]
export const ROADMAP_FIRST_TRACK_ANGLE = 28

/** [from, to, why]. An edge inside one track is drawn solid, an edge between tracks dashed. */
export const ROADMAP_EDGES: ReadonlyArray<readonly [string, string, string]> = [
  ['web', 'app', '화면을 만들어 본 뒤 앱의 화면과 상태로'],
  ['python', 'sql', '변수와 반복을 안 뒤 데이터 조회'],
  ['security', 'web-hacking', '보안 기초(HTTP·세션)를 먼저'],
  ['web', 'web-hacking', '웹 구조를 알아야 공격 지점이 보인다'],
  ['security', 'app-hacking', '보안 기초를 먼저'],
  ['app', 'app-hacking', '앱 구조를 알아야 분석할 수 있다'],
  ['security', 'system-hacking', '보안 기초를 먼저'],
  ['c', 'system-hacking', '메모리와 포인터 이해가 바탕'],
  ['system-hacking', 'pwnable', '권한·프로세스를 안 뒤 메모리 버그로'],
  ['pwnable', 'reversing', '메모리와 디스어셈블리를 안 뒤 크랙미로'],
  ['security', 'log-analysis', '공격 흔적을 읽으려면 보안 기초'],
  ['python', 'log-analysis', '로그를 Python으로 집계'],
  ['security', 'forensics', '보안 기초를 먼저'],
  ['python', 'misc', '자동화에 Python을 쓴다'],
]
