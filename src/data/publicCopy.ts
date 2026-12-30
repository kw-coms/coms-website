// Copy shown to guests that the build also writes into the static HTML of the public pages
// (src/routes/publicPageBody.ts). Plain data on purpose: vite.config.js and the unit tests load it.

export const activitiesDetailTopics = [
  'HTML, CSS, JavaScript, React 기반 웹 개발',
  'C, Python, Java 등 프로그래밍 기초와 문제 해결',
  'Arduino와 센서를 활용한 임베디드 실습',
  'Git, GitHub, 협업 도구를 활용한 팀 개발',
  '공모전, 해커톤, 개인 프로젝트 준비',
]

export const projectsDetailOutputs = [
  'COM\'s 공식 웹사이트와 운영 도구',
  '아두이노 기초 교육용 실습 예제',
  '웹 개발 스터디 결과물과 개인 포트폴리오',
  '공모전, 해커톤, 자유 주제 제작물',
  '동아리 자료실과 커뮤니티 개선 기능',
]

export const aboutStories = [
  {
    letter: 'C', word: 'Code', title: '같은 문제를, 다른 방법으로.',
    body: 'Python과 알고리즘 스터디에서 코드를 실행하고 서로의 풀이를 비교합니다. 왜 작동하는지 설명하는 과정까지 함께 배웁니다.',
    to: '/activities', label: '스터디와 활동 보기', image: '/cms/0-18.webp',
  },
  {
    letter: 'M', word: 'Make', title: '배운 것을, 실제로 작동하게.',
    body: '부원들이 동아리 웹사이트를 만들었고, 팀 프로젝트와 해커톤에서 아이디어를 서비스와 도구로 옮깁니다.',
    to: '/projects', label: '프로젝트 보기', image: '/cms/1-18.webp',
  },
  {
    letter: 'S', word: 'Share', title: '배운 것을, 다음 사람에게.',
    body: '세미나에서 풀이를 나누고 코드를 함께 읽습니다. 부원이 쓴 글은 2026년 1학기 학술회지 제57호로 엮었습니다.',
    to: '/apps', label: '부원 작품 보기', image: '/cms/2-18.webp',
  },
] as const
