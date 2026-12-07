import { STUDIES } from '../pages/study/studies'
import { studyOutline } from '../pages/study/studyOutline'
import { labMissions, missionUrl } from '../pages/study/exercises/labMissions'
import { certificationCards } from '../pages/study/practice/certificationDirectory'
import { CTF_CATEGORIES } from '../pages/ctf/ctfLabels'
import type { QuickItem } from '../utils/quickSearch'

// Study tracks, their chapters and the Circuit Lab missions for quick search. The Lab itself is already a page entry (navGroups). Built from small static
// modules (no lesson text, no problem statements), so the dialog opens as fast as before.

export const studyQuickItems: QuickItem[] = [
  ...STUDIES.flatMap((study) => [
    {
      id: `study:${study.id}`,
      group: 'study' as const,
      title: study.title,
      hint: study.subtitle,
      path: `/study/${study.id}`,
      keywords: `${study.description} ${study.tags.join(' ')}`,
    },
    ...(studyOutline[study.id] ?? []).map((chapter): QuickItem => ({
      id: `study:${study.id}#${chapter.id}`,
      group: 'study',
      title: chapter.title,
      hint: study.title,
      path: `/study/${study.id}#${chapter.id}`,
      keywords: `${study.title} ${study.tags.join(' ')}`,
    })),
  ]),
  {
    id: 'study:certifications',
    group: 'study',
    title: '자격증 연습',
    hint: '필기·실무 연습',
    path: '/study/certifications',
    keywords: '자격증 시험 필기 실기 실무 기출',
  },
  ...certificationCards.map((card): QuickItem => ({
    id: `study:certification-${card.id}`,
    group: 'study',
    title: card.title,
    hint: `자격증 · ${card.provider}`,
    path: `/study/certifications/${card.id}`,
    keywords: `${card.focus} 자격증 필기 실무`,
  })),
  // The CTF room itself is a menu page; its categories open the list filtered.
  ...Object.entries(CTF_CATEGORIES).map(([category, label]): QuickItem => ({
    id: `study:ctf-${category}`,
    group: 'study',
    title: `CTF ${label}`,
    hint: 'CTF 문제실',
    path: `/study/ctf?category=${category}`,
    keywords: 'ctf 문제실 보안 실습 플래그',
  })),
  { id: 'study:algorithm-battles', group: 'study', title: '친선 배틀', hint: '알고리즘 문제', path: '/study/algorithms/battles', keywords: '알고리즘 대결 친구 문제 대결' },
  { id: 'study:algorithm-tournaments', group: 'study', title: '알고리즘 대회', hint: '알고리즘 문제', path: '/study/algorithms/tournaments', keywords: '토너먼트 라운드 대회 코딩테스트' },
  { id: 'study:algorithm-problem-sets', group: 'study', title: '문제집', hint: '알고리즘 문제', path: '/study/algorithms/problem-sets', keywords: '알고리즘 문제 모음 공유 내 문제집' },
  ...labMissions.map((mission): QuickItem => ({
    id: `study:lab-${mission.id}`,
    group: 'study',
    title: mission.title,
    hint: `Lab 미션 ${mission.level}단계`,
    path: missionUrl(mission.id),
    keywords: '회로 아두이노 미션',
  })),
]
