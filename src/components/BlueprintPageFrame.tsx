import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { getPublicSiteSettings } from '../services/siteSettingsApi'
import { navGroups, navItemPages, navPages } from '../data/homeContent'
import { useAppearanceTheme } from '../utils/useAppearanceTheme'

// Blueprint theme: every inner page is a drawing sheet. A frame with grid references (A-H across, 1-8 down) runs around the window and
// the page ends with a title block: page name, sheet number by section (M-02 = members, second entry), date, scale and revision.
// It only prints facts the app already has (the route, the page title, today's date, the club's semester label).

const LETTER: Record<string, string> = { club: 'C', study: 'S', members: 'M' }
const COLS = 'ABCDEFGH'.split('')
const ROWS = ['1', '2', '3', '4', '5', '6', '7', '8']

function sheetNo(pathname: string) {
  let best = ''
  let hit = 'G-00'
  for (const g of navGroups) {
    g.items.flatMap(navItemPages).forEach((item, k) => {
      const path = (item as { path?: string }).path
      if (path && path !== '/' && (pathname === path || pathname.startsWith(`${path}/`)) && path.length > best.length) { best = path; hit = `${LETTER[g.id] ?? 'G'}-${String(k + 1).padStart(2, '0')}` }
    })
  }
  return hit
}

function routeName(pathname: string) {
  let best = ''
  let label = ''
  for (const item of navPages) {
    const path = (item as { path?: string }).path
    if (path && path !== '/' && (pathname === path || pathname.startsWith(`${path}/`)) && path.length > best.length) { best = path; label = (item as { label?: string }).label ?? '' }
  }
  return label
}

const today = () => new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Seoul' }).format(new Date()).replace(/\.\s*/g, '.').replace(/\.$/, '')

function Frame() {
  const { pathname } = useLocation()
  const settings = useQuery({ queryKey: ['site-settings', 'public'], queryFn: getPublicSiteSettings }).data
  const fromRoute = routeName(pathname)
  const [seen, setSeen] = useState({ path: pathname, name: '' })
  useEffect(() => {
    // The route's menu label is right on first paint; the page's own h1 refines it as soon as it is in the DOM.
    const root = document.getElementById('main-content')
    if (!root) return
    const read = () => {
      // A two-line title is one <h1> with a <br>; textContent drops the break and glues "C 언어" to "변수부터".
      const title = root.querySelector('h1')?.cloneNode(true) as HTMLElement | undefined
      title?.querySelectorAll('br').forEach((br) => br.replaceWith(' '))
      const h = title?.textContent?.replace(/\s+/g, ' ').trim()
      if (h) setSeen((cur) => (cur.path === pathname && cur.name === h ? cur : { path: pathname, name: h }))
    }
    read()
    const mo = new MutationObserver(read)
    mo.observe(root, { childList: true, subtree: true, characterData: true })
    return () => mo.disconnect()
  }, [pathname])
  const name = (seen.path === pathname && seen.name) || fromRoute
  return (
    <>
      <div className="bp-pg-frame" aria-hidden="true">
        <ol className="bp-pg-refs bp-pg-refs--cols">{COLS.map((c) => <li key={c}>{c}</li>)}</ol>
        <ol className="bp-pg-refs bp-pg-refs--left">{ROWS.map((c) => <li key={c}>{c}</li>)}</ol>
      </div>
      <div className="bp-pg-tbwrap" aria-hidden="true">
        <dl className="bp-pg-tb">
          <div className="bp-pg-tb__wide"><dt>도면명</dt><dd>{name || 'COM’s'}</dd></div>
          <div><dt>시트</dt><dd>{sheetNo(pathname)}</dd></div>
          <div><dt>작성일</dt><dd>{today()}</dd></div>
          <div><dt>축척</dt><dd>NTS</dd></div>
          <div><dt>개정</dt><dd>{settings?.semesterLabel || '—'}</dd></div>
        </dl>
      </div>
    </>
  )
}

export default function BlueprintPageFrame() {
  const theme = useAppearanceTheme()
  const { pathname } = useLocation()
  if (theme !== 'blueprint' || pathname === '/') return null
  return <Frame />
}
