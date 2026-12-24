import { Users, type LucideIcon } from 'lucide-react'

// What the one-screen home leads to, and what each entry says about itself. Read by the shared home (CompactHome) and by the
// themes that draw their own (themes/oneScreen), so an entry added here appears in all of them.
export type HomeRow = { id: string; label: string; note: string; path?: string; icon?: LucideIcon }

// The directory: three groups a visitor actually looks for, each row saying what is behind it.
export const homeGroups: { id: string; title: string; rows: HomeRow[] }[] = [
  {
    id: 'about',
    title: '동아리',
    rows: [
      { id: 'about', label: '동아리 소개', note: '어떤 동아리이고 무엇을 하는지' },
      { id: 'activities', label: '활동 보기', note: '올해 한 일과 다가오는 일정' },
      { id: 'contact', label: '문의하기', note: '공동 행사·연합 활동 제안' },
    ],
  },
  {
    id: 'activities',
    title: '함께 배우기',
    rows: [
      { id: 'study-groups', label: '스터디 모임', note: '함께할 스터디를 찾거나 제안하기', path: '/study/groups', icon: Users },
    ],
  },
  {
    id: 'projects',
    title: '만들고 겨루기',
    rows: [
      { id: 'projects', label: '프로젝트', note: '부원들이 만든 프로젝트' },
      { id: 'hackathon', label: '해커톤', note: '해커톤 작품과 결과' },
    ],
  },
]

export const learningLinks: HomeRow[] = [
  { id: 'study', label: '스터디 자료', note: '입문 강의' },
  { id: 'algorithms', label: '오늘의 문제', note: '알고리즘 풀이', path: '/study/algorithms#daily-challenge' },
  { id: 'lab', label: '회로 Lab', note: '아두이노 실습' },
  { id: 'apps', label: '부원 작품', note: '직접 만든 웹·앱' },
]

export const memberLinks = ['community', 'resources', 'monthly-calendar', 'team-projects', 'activity-events']
export const toolLinks = ['gatherings', 'meet', 'attendance', 'draw']
