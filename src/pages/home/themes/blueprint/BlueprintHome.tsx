import { useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { useCalm } from '../../../../hooks/useCalm'
import { useMediaQuery } from '../../../../hooks/usePhone'
import { isFullPageLink } from '../../../../utils/fullPageLink'
import { FOUNDED_YEAR } from '../../kit/summaries'
import RoomNowCard from '../../RoomNowCard'
import { FACE, type Face } from '../logoCube'
import { useOneScreen, type HomeEntry, type OneScreenProps } from '../oneScreen'
import { LETTER } from './faces'
import { GLYPHS, INK_BOX } from './geometry'
import { todayText } from './layout'
import LineCube from './LineCube'
import { Refs } from './Sheet'

// The one-screen home of the blueprint theme: one sheet of the scroll home's drawing set. The club's logo is a cube, so it is drafted the
// way a solid is: front view C, top view S above it, right view M beside it, joined by projection lines, and the isometric view in the
// free corner. Each view stands next to the pages of its group; pointing at a group turns the cube to that face.

const VIEW: Record<Face, string> = { C: '정면도', S: '평면도', M: '우측면도' }
const ORDER: Face[] = ['S', 'C', 'M']
const [X0, Y0, X1, Y1] = INK_BOX

function EntryLink({ entry }: { entry: HomeEntry }) {
  return (
    <Link to={entry.to} reloadDocument={isFullPageLink(entry.to)}>
      <strong>{entry.label}</strong>
      {entry.note && <small>{entry.note}</small>}
    </Link>
  )
}

export default function BlueprintHome(props: OneScreenProps) {
  const { member, settings } = props
  const calm = useCalm()
  const stacked = useMediaQuery('(max-width: 699px)') // where theme-blueprint-home.css puts the views in one column
  const { lead, recruit, groups, today, tools } = useOneScreen(props)
  const [face, setFace] = useState<Face | null>(null)
  const front = lead === 'intro' ? null : FACE[groups[0].id] // the site layout's first group faces the visitor
  // The projection fixes where a view stands, so there the keyboard follows the drawing (top view, front view, right view) and the
  // layout's first group is the cube's face. One column stacks the groups in the layout's own order.
  const views = stacked ? groups : [...groups].sort((a, b) => ORDER.indexOf(FACE[a.id]) - ORDER.indexOf(FACE[b.id]))
  const title = settings.homeHeroTitle
  const year = new Date().getFullYear()
  const cohort = `${settings.recruitCohort} ${recruit.label}`.trim()

  return (
    <main className="bp-scroll bp-home theme-home" data-motion={calm ? undefined : 'on'}>
      <div className="bp-paper" aria-hidden="true"><i className="bp-paper__fine" /><i className="bp-paper__coarse" /></div>
      <div className="bp-sheet bph-sheet">
        <div className="bp-sheet__paper">
          <i className="bp-sheet__grid" aria-hidden="true" />
          <Refs />
          <div className="bp-sheet__in">
            <div className="bph-lead">
              <header id="opening">
                <h1 style={{ '--bph-n': [...title].length } as CSSProperties}>
                  {/^COM['’]s$/i.test(title.trim())
                    ? <>
                        <svg className="bph-mark" viewBox={`${X0 - 3} ${Y0 - 3} ${X1 - X0 + 6} ${Y1 - Y0 + 6}`} aria-hidden="true" focusable="false">{GLYPHS.map((glyph) => <path key={glyph.id} d={glyph.d} fillRule="evenodd" />)}</svg>
                        <span className="bp-sr">{title}</span>
                      </>
                    : title}
                </h1>
                <p className="bph-years"><span>{FOUNDED_YEAR}년 창립</span><b>{year - FOUNDED_YEAR}주년</b><span>{year}년</span></p>
                <p className="bph-copy">{settings.homeHeroCopy}</p>
              </header>
              {lead === 'works' && <figure className="bph-photo"><img src="/site-layout-lab.jpg" width="1152" height="591" decoding="async" alt="COM’s 회로 Lab에서 아두이노와 LED 회로를 연결한 화면" /><figcaption>참고 사진<span>회로 Lab에서 만든 회로</span></figcaption></figure>}
              {member ? (
                <section className="bph-news" aria-label="오늘">
                  <ul>{today.map((entry) => <li key={entry.id}><EntryLink entry={entry} /></li>)}</ul>
                  <RoomNowCard />
                </section>
              ) : (
                <section id="recruit" className="bph-recruit" aria-labelledby="bph-recruit">
                  <h2 id="bph-recruit">{cohort}</h2>
                  <div className="bp-actions">
                    <Link className="apple-action-primary" to="/recruit">{recruit.canApply ? '지원하기' : '모집 알림 받기'}<ArrowRight size={16} aria-hidden="true" /></Link>
                    <Link className="apple-action-secondary" to="/recruit-notice">모집 공지</Link>
                  </div>
                  <p>{settings.recruitmentPeriod}</p>
                </section>
              )}
            </div>

            <nav className="bph-views" aria-label="전체 페이지">
              <LineCube calm={calm} face={face} front={front} />
              <i className="bph-proj bph-proj--v" aria-hidden="true" />
              <i className="bph-proj bph-proj--h" aria-hidden="true" />
              {views.map((group) => {
                const letter = FACE[group.id]
                return (
                  <section
                    key={group.id} id={group.id} className="bph-view" data-face={letter} data-on={face === letter || undefined} aria-labelledby={`${group.id}-h`}
                    onPointerEnter={() => setFace(letter)} onPointerLeave={() => setFace(null)} onFocus={() => setFace(letter)} onBlur={() => setFace(null)}
                  >
                    <svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">
                      <rect width="100" height="100" />
                      <polygon points={LETTER[letter].map(([x, y]) => `${x * 100},${y * 100}`).join(' ')} />
                    </svg>
                    <div>
                      <h2 id={`${group.id}-h`}>{group.title}<small aria-hidden="true">{VIEW[letter]}</small></h2>
                      <ul>{group.entries.map((entry) => <li key={entry.id} data-id={entry.id}><EntryLink entry={entry} /></li>)}</ul>
                    </div>
                  </section>
                )
              })}
              {member && (
                <section id="members" className="bph-parts" aria-labelledby="members-h">
                  <h2 id="members-h">부원</h2>
                  <ul>{tools.map((entry) => <li key={entry.id}><EntryLink entry={entry} /></li>)}</ul>
                </section>
              )}
            </nav>

            <dl className="bp-tb" aria-label="표제란">
              <div className="bp-tb__wide"><dt>도면명</dt><dd>COM’s · 한눈에 보기</dd></div>
              {settings.recruitRoom && <div><dt>동아리방</dt><dd>{settings.recruitRoom}</dd></div>}
              <div><dt>작성일</dt><dd>{todayText()}</dd></div>
              <div className="bp-tb__proj"><dt>투상법</dt><dd>제3각법</dd></div>
              <div className="bp-tb__proj"><dt>축척</dt><dd>NTS</dd></div>
            </dl>
          </div>
        </div>
      </div>
    </main>
  )
}
