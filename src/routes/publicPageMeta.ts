// Link-preview metadata for the public pages.
//
// The site is one SPA with one index.html, so every shared link — /recruit in a KakaoTalk
// chat, /apps on Slack — used to unfurl as the home page: crawlers read the HTML and never run
// the app. The build (vite.config.js) writes one <path>.html per page below with its own
// title, description, canonical URL and readable text (publicPageBody.ts), and nginx serves it
// before falling back to index.html.
// The app itself is identical in every copy.

import { STUDIES } from '../pages/study/studies.ts'
import { STATIC_BODY_CSS, homeStructuredData, renderPublicPageBody } from './publicPageBody.ts'

export const SITE_URL = 'https://coms.kw.ac.kr'
/** What nginx serves for `/` (nginx.frontend.conf `location = /`). */
export const HOME_HTML_FILE = '_home.html'

export interface PublicPageMeta {
  path: string
  /** Tab title, in the "<label> | KW COM's" form documentTitleFor() uses at runtime. */
  title: string
  description: string
  image?: string
  imageAlt?: string
}

export const PUBLIC_PAGE_META: PublicPageMeta[] = [
  {
    path: '/about',
    title: "동아리 소개 | KW COM's",
    description: "COM's는 광운대학교 학생들이 컴퓨터와 소프트웨어를 함께 공부하고, 실제 프로젝트로 연결하는 중앙 컴퓨터 학술동아리입니다.",
  },
  {
    path: '/contact',
    title: "협업 제안 | KW COM's",
    description: "공동 행사, 세미나, 팀 프로젝트 등 광운대학교 COM's와 함께하고 싶은 일을 제안해 주세요.",
  },
  {
    path: '/activities',
    title: "활동 | KW COM's",
    description: '정기 세미나, 분야별 스터디, 코드 리뷰, 작은 제작 과제로 이어지는 COM\'s의 활동을 소개합니다.',
  },
  {
    path: '/projects',
    title: "프로젝트 | KW COM's",
    description: '동아리 안에서 쓰이는 서비스부터 교육용 실습까지, COM\'s 부원들이 팀으로 만든 프로젝트를 소개합니다.',
  },
  {
    path: '/study',
    title: "스터디 자료 | KW COM's",
    description: "웹, 아두이노, C, Java, Python까지. COM's 스터디 자료를 골라 순서대로 따라 해 보세요.",
  },
  {
    path: '/study/algorithms',
    title: "알고리즘 문제 | KW COM's",
    description: '오늘의 문제와 주간 문제에 도전하세요. COM’s 동아리원은 C, Java, Python으로 풀고 자동 채점할 수 있어요.',
  },
  {
    path: '/study/algorithms/external',
    title: "외부 알고리즘 문제 | KW COM's",
    description: 'Codeforces 문제 제목, 태그와 레이팅을 찾아 원문에서 문제를 열어 보세요.',
  },
  {
    path: '/study/ctf',
    title: "CTF 문제실 | KW COM's",
    description: '웹·앱, 로그·네트워크, 포렌식·암호 자료를 분석해 플래그를 찾는 광운대학교 COM’s 보안 실습입니다.',
  },
  {
    path: '/opportunities',
    title: "외부 일정 | KW COM's",
    description: '공식 출처의 해커톤, 코딩 대회, SSAFY·SW마에스트로·부트캠프 등 외부 일정을 확인하세요.',
  },
  {
    path: '/notices',
    title: "공지 | KW COM's",
    description: "COM's 공지와 스터디, 소모임, 홍보, 취업 정보를 확인하세요. 회원 전용 공지는 로그인한 동아리원에게만 표시됩니다.",
    image: `${SITE_URL}/og-notices.jpg`,
    imageAlt: "KW COM's 공지사항",
  },
  {
    path: '/updates',
    title: "업데이트 소식 | KW COM's",
    description: "COM's 웹사이트의 새 기능과 개선 사항을 날짜별로 확인할 수 있어요.",
  },
  ...STUDIES.map((study) => {
    const description = `COM's ${study.title} 스터디. ${study.description}`
    return {
      path: `/study/${study.id}`,
      title: `${study.title} | KW COM's`,
      description: description.length <= 160 ? description : study.description,
    }
  }),
  {
    path: '/apps',
    title: "작품 | KW COM's",
    description: '부원들이 직접 만든 웹사이트·앱·게임 프로젝트를 한곳에서 열어 보세요.',
  },
  {
    path: '/sponsors',
    title: "후원 | KW COM's",
    description: 'COM\'s의 활동을 함께 만들어 주신 후원자분들을 소개합니다.',
  },
  {
    path: '/privacy',
    title: "개인정보처리방침 | KW COM's",
    description: 'COM\'s 웹사이트가 수집하는 개인정보의 항목, 이용 목적, 보관 기간과 삭제 요청 방법을 안내합니다.',
  },
  {
    path: '/recruit',
    title: "지원하기 | KW COM's",
    description: '광운대 컴퓨터·코딩 동아리 COM\'s에 지원하세요. 코딩이 처음이어도 괜찮고, 로그인 없이 지원서를 낼 수 있어요.',
  },
  {
    path: '/recruit-notice',
    title: "모집 공지 | KW COM's",
    description: '광운대 컴퓨터·코딩 동아리 COM\'s의 신입 부원 모집 일정과 지원 안내를 확인하세요.',
  },
  {
    path: '/draw',
    title: "조 편성·뽑기 | KW COM's",
    description: '이름을 넣고 조를 나누거나, 발표 순서를 정하거나, 한 명을 뽑습니다. 입력한 이름은 브라우저 밖으로 나가지 않습니다.',
  },
]

function escapeAttribute(value: string) {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function escapeText(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function replaceMetaContent(html: string, attribute: 'name' | 'property', key: string, content: string) {
  const pattern = new RegExp(`(<meta\\s+${attribute}="${key}"\\s+content=")[^"]*(")`)
  if (!pattern.test(html)) throw new Error(`index.html has no <meta ${attribute}="${key}">`)
  return html.replace(pattern, `$1${escapeAttribute(content)}$2`)
}

/** index.html rewritten for one public page. Throws if index.html lost a tag it relies on. */
export function renderPublicPageHtml(indexHtml: string, page: PublicPageMeta): string {
  const url = `${SITE_URL}${page.path}`
  let html = indexHtml
  if (!/<title>[^<]*<\/title>/.test(html)) throw new Error('index.html has no <title>')
  html = html.replace(/<title>[^<]*<\/title>/, `<title>${escapeText(page.title)}</title>`)
  html = replaceMetaContent(html, 'name', 'description', page.description)
  html = replaceMetaContent(html, 'property', 'og:title', page.title)
  html = replaceMetaContent(html, 'property', 'og:description', page.description)
  html = replaceMetaContent(html, 'property', 'og:url', url)
  if (page.image) html = replaceMetaContent(html, 'property', 'og:image', page.image)
  if (page.imageAlt) html = replaceMetaContent(html, 'property', 'og:image:alt', page.imageAlt)
  const canonical = /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/
  if (!canonical.test(html)) throw new Error('index.html has no <link rel="canonical">')
  html = html.replace(canonical, `<link rel="canonical" href="${escapeAttribute(url)}" />`)
  return withStaticBody(html, renderPublicPageBody(page))
}

/**
 * index.html for `/` itself. It is a separate file (nginx `location = /`) because index.html is also the
 * fallback of every other route, where the home page's text would be wrong.
 */
export function renderHomePageHtml(indexHtml: string): string {
  // `<` is escaped so no value can close the script element.
  const data = JSON.stringify(homeStructuredData()).replace(/</g, '\\u003c')
  const html = indexHtml.replace('</head>', () => `  <script type="application/ld+json">${data}</script>\n  </head>`)
  return withStaticBody(html, renderPublicPageBody(null))
}

function withStaticBody(html: string, body: string) {
  const root = '<div id="root"></div>'
  if (!html.includes(root)) throw new Error('index.html has no empty #root')
  // Function replacers: `$` in the copy must not be read as a replacement pattern.
  return html
    .replace('</head>', () => `  <style>${STATIC_BODY_CSS}</style>\n  </head>`)
    .replace(root, () => `<div id="root">${body}</div>`)
}
