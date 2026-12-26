import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, ArrowUpRight, Pause, Play } from 'lucide-react'
import { useCalm } from '../../hooks/useCalm'
import { listClubProjects } from '../../services/clubProjectApi'
import { projectImageHref, safeProjectLinkUrl } from '../../utils/appProjectUrls'
import { dailyPick } from '../../utils/dailyPick'
import type { HomeProject } from './kit/useHomeData'
import './works-wall.css'

type ListedWork = HomeProject & { reviewStatus?: string }
export type WallWork = HomeProject & { image: string }

const COLUMNS = [0, 1, 2]
const SHOWN = 9
const FRONT_MS = 7000
/** Two different works to a column. With fewer the wall would only repeat itself. */
const FEWEST = 6

/** The works with a picture, another nine each day. Empty while they load, null when there are too few for a wall. */
// eslint-disable-next-line react-refresh/only-export-components
export function useWallWorks(enabled: boolean): WallWork[] | null {
  const { data, isPending } = useQuery({ queryKey: ['home', 'folio-projects'], queryFn: listClubProjects, enabled, retry: false, refetchOnWindowFocus: false })
  if (!enabled) return null
  if (isPending) return []
  const works = (Array.isArray(data) ? data as ListedWork[] : []).flatMap((work) => {
    // Managers and makers also get works that are still in review; the first screen shows what everyone sees.
    if (work.reviewStatus && work.reviewStatus !== 'APPROVED') return []
    const image = projectImageHref(work.images?.[0]?.url)
    return image ? [{ ...work, image }] : []
  })
  return works.length < FEWEST ? null : dailyPick(works, SHOWN, new Date())
}

/**
 * Wide screens: members' works drift dimly behind the club's name, and one of them stands in front with its links. The wall
 * is for the pointer only (a click brings that work to the front), so the keyboard is not led through moving copies.
 */
export function WorksWall({ works }: { works: WallWork[] }) {
  const calm = useCalm()
  const [still, setStill] = useState(false)
  const [at, setAt] = useState(0)
  // While someone is on the front work, with the pointer or the keyboard, it does not change under them.
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const held = hovered || focused
  const front = works[at % (works.length || 1)]
  useEffect(() => {
    if (still || calm || held || works.length < 2) return
    const timer = window.setTimeout(() => setAt((now) => (now + 1) % works.length), FRONT_MS)
    return () => window.clearTimeout(timer)
  }, [still, calm, held, at, works.length])
  // The browser looks for :hover again only when the pointer moves, but here the works move: a resting pointer would go on
  // naming the one that has left. So the wall looks for itself, a few times a second while the pointer is on it.
  const pointer = useRef<{ x: number; y: number } | null>(null)
  const [over, setOver] = useState(false)
  const [named, setNamed] = useState<string>()
  const look = () => setNamed(pointer.current ? document.elementFromPoint(pointer.current.x, pointer.current.y)?.closest<HTMLElement>('[data-tile]')?.dataset.tile : undefined)
  const follow = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse') return
    pointer.current = { x: event.clientX, y: event.clientY }
    setOver(true)
    look()
  }
  const leave = () => {
    pointer.current = null
    setOver(false)
    look()
  }
  useEffect(() => {
    if (!over) return
    const timer = window.setInterval(look, 250)
    return () => window.clearInterval(timer)
  }, [over])
  // A column holds its works an even number of times, so moving up by half its height brings it back to where it began.
  const column = (part: number) => {
    const items = works.filter((_, i) => i % COLUMNS.length === part)
    return Array.from({ length: items.length && 2 * Math.ceil(6 / items.length) }, (_, copy) => items.map((work) => (
      <li key={`${work.id}-${copy}`}>
        <button type="button" tabIndex={-1} data-tile={`${work.id}-${copy}`} className={named === `${work.id}-${copy}` ? 'is-named' : undefined} onClick={() => setAt(works.indexOf(work))}>
          <img src={work.image} alt="" loading="lazy" decoding="async" width={1280} height={800} />
          <span>{work.title}{work.madeBy && <small>{work.madeBy}</small>}</span>
        </button>
      </li>
    )))
  }
  return (
    <div className={`works-wall${still || calm ? ' is-still' : ''}`}>
      <div className="works-wall__columns" aria-hidden="true" onPointerMove={follow} onPointerLeave={leave}><div>{COLUMNS.map((part) => <ul key={part}>{column(part)}</ul>)}</div></div>
      <div className="works-wall__light" aria-hidden="true"><i /><i /><i /></div>
      {front && (
        <section className="works-front" aria-label="부원 작품" onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
          <Link className="works-front__shot" to={`/apps/${front.id}`} tabIndex={-1} aria-hidden="true">
            {works.map((work) => <img key={work.id} className={work === front ? 'is-on' : undefined} src={work.image} alt="" decoding="async" width={1280} height={800} />)}
          </Link>
          <div>
            <p><strong>{front.title}</strong>{front.madeBy && <small>{front.madeBy}</small>}</p>
            {safeProjectLinkUrl(front.linkUrl) && <a href={safeProjectLinkUrl(front.linkUrl)!} target="_blank" rel="noreferrer" aria-label={`${front.title} 열어 보기`}>열어 보기 <ArrowUpRight size={16} aria-hidden="true" /></a>}
            <Link className="works-front__more" to={`/apps/${front.id}`} aria-label={`${front.title} 자세히 보기`}>자세히 보기 <ArrowRight size={16} aria-hidden="true" /></Link>
          </div>
        </section>
      )}
      {works.length > 0 && !calm && (
        <button type="button" aria-label={still ? '작품 다시 움직이기' : '작품 움직임 멈추기'} onClick={() => setStill(!still)}>
          {still ? <Play size={16} aria-hidden="true" /> : <Pause size={16} aria-hidden="true" />}
        </button>
      )}
    </div>
  )
}

/** Narrow screens: the works in one row to swipe, nothing moves by itself. */
export function WorksRow({ works }: { works: WallWork[] }) {
  // One empty place while the works load, so the page below does not jump.
  if (!works.length) return <div className="works-row"><ul><li><span className="works-row__shot" /><div><p><strong>&nbsp;</strong><small>&nbsp;</small></p></div></li></ul></div>
  return (
    <section className="works-row" aria-label="부원 작품">
      <ul>
        {works.map((work, i) => {
          const href = safeProjectLinkUrl(work.linkUrl)
          return (
            <li key={work.id}>
              <Link className="works-row__shot" to={`/apps/${work.id}`} aria-label={`${work.title} 자세히 보기`}>
                <img src={work.image} alt="" loading={i ? 'lazy' : 'eager'} decoding="async" width={1280} height={800} />
              </Link>
              <div>
                <p><strong>{work.title}</strong><small>{work.madeBy || '\u00a0'}</small></p>
                {href && <a href={href} target="_blank" rel="noreferrer" aria-label={`${work.title} 열어 보기`}>열어 보기 <ArrowUpRight size={15} aria-hidden="true" /></a>}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
