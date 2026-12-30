// Readable text for the static HTML of the public pages.
//
// The app draws every page in the browser, so a crawler that does not run scripts used to get an
// empty <div id="root">. The build writes this text into it. React clears #root on its first
// render, so a visitor sees it only when the app is slow to start or cannot run.
//
// Only what a guest can read on the same page belongs here: no members-only material, and nothing the
// officers edit in the admin screen (fee, room, recruit period), which would go stale in a file.

import { aboutStories, activitiesDetailTopics, projectsDetailOutputs } from '../data/publicCopy.ts'
import { STUDIES } from '../pages/study/studies.ts'
import { studyOutline } from '../pages/study/studyOutline.ts'

const CLUB_LINE = "KW COM's(컴스)는 광운대학교 학생들이 함께 공부하고 프로젝트를 만드는 중앙 컴퓨터 학술동아리입니다."

const LINKS: [path: string, label: string][] = [
  ['/', '홈'],
  ['/about', '동아리 소개'],
  ['/activities', '활동'],
  ['/projects', '프로젝트'],
  ['/apps', '부원 작품'],
  ['/study', '스터디 자료'],
  ['/study/algorithms', '알고리즘 문제'],
  ['/study/ctf', 'CTF 문제실'],
  ['/notices', '공지'],
  ['/recruit', '지원하기'],
  ['/contact', '협업 제안'],
]

// Hidden for the first 1.5 s: the app is normally up by then, and this text must not flash before it.
// The site's own colour variables, so a visitor who chose dark mode gets readable text too.
export const STATIC_BODY_CSS = [
  '@keyframes static-page{to{visibility:visible}}',
  '.static-page{visibility:hidden;animation:static-page 0s 1.5s forwards;max-width:720px;margin:0 auto;padding:48px 20px;line-height:1.7;color:var(--app-text,#1d1d1f)}',
  '.static-page h1{font-size:28px;font-weight:700}',
  '.static-page h2{margin-top:28px;font-size:20px;font-weight:700}',
  '.static-page a{color:var(--app-accent-text,#0066cc);text-decoration:underline}',
  '.static-page nav ul{display:flex;flex-wrap:wrap;gap:4px 16px;margin-top:32px}',
].join('')

const escape = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const p = (text: string) => `<p>${escape(text)}</p>`
const h2 = (text: string) => `<h2>${escape(text)}</h2>`
const list = (items: string[]) => `<ul>${items.map((item) => `<li>${escape(item)}</li>`).join('')}</ul>`
const link = (path: string, label: string) => `<a href="${escape(path)}">${escape(label)}</a>`

const stories = () => aboutStories.map((story) => h2(`${story.word}: ${story.title}`) + p(story.body)).join('')

const studyList = () =>
  `<ul>${STUDIES.map((study) => `<li>${link(`/study/${study.id}`, study.title)} ${escape(study.description)}</li>`).join('')}</ul>`

function details(path: string): string {
  if (path === '/about') return stories()
  if (path === '/activities') return h2('활동에서 다루는 주제') + list(activitiesDetailTopics)
  if (path === '/projects') return h2('프로젝트가 남기는 결과물') + list(projectsDetailOutputs)
  if (path === '/study') return h2('스터디 과목') + studyList()
  const study = STUDIES.find((item) => path === `/study/${item.id}`)
  if (!study) return ''
  const chapters = studyOutline[study.id] ?? []
  return p(study.subtitle) + (chapters.length ? h2('목차') + list(chapters.map((chapter) => chapter.title)) : '')
}

/** The text of one public page, or of the home page for null. */
export function renderPublicPageBody(page: { path: string; title: string; description: string } | null): string {
  const content = page
    ? `<h1>${escape(page.title.replace(/ \| KW COM's$/, ''))}</h1>${p(page.description)}${details(page.path)}`
    : `<h1>${escape("KW COM's 광운대학교 컴퓨터 학술동아리")}</h1>`
      + p('배우고, 만들고, 성장하는 광운대학교 컴퓨터 학술동아리. 광운대에서 코딩 동아리를 찾는다면, 처음 시작하는 사람도 함께할 수 있습니다.')
      + stories()
      + h2('활동에서 다루는 주제') + list(activitiesDetailTopics)
      + p('코딩이 처음이어도 괜찮아요. 로그인 없이 지원할 수 있습니다.')
  const nav = `<nav><ul>${LINKS.filter(([path]) => path !== (page?.path ?? '/')).map(([path, label]) => `<li>${link(path, label)}</li>`).join('')}</ul></nav>`
  return `<main class="static-page">${content}${nav}${p(CLUB_LINE)}</main>`
}

/** Tells search engines that the names people use and the club's channels are this one club. */
export function homeStructuredData() {
  const url = 'https://coms.kw.ac.kr/'
  return {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebSite', '@id': `${url}#website`, url, name: "KW COM's", alternateName: ["COM's", '컴스', "광운대학교 COM's"], inLanguage: 'ko', publisher: { '@id': `${url}#club` } },
      {
        '@type': 'Organization',
        '@id': `${url}#club`,
        url,
        name: "KW COM's",
        alternateName: ["COM's", '컴스'],
        description: CLUB_LINE,
        logo: `${url}icon-512.png`,
        foundingDate: '1969',
        parentOrganization: { '@type': 'CollegeOrUniversity', name: '광운대학교', url: 'https://www.kw.ac.kr/' },
        sameAs: ['https://www.instagram.com/kw_coms', 'https://github.com/kw-coms', 'https://www.youtube.com/@kw_coms'],
      },
    ],
  }
}
