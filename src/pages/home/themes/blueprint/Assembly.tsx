import { useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'
import { projectAddressLabel, safeProjectLinkUrl } from '../../../../utils/appProjectUrls'
import type { HomeProject } from '../../kit/useHomeData'

// Sheet A-03: the member apps as an exploded assembly. One plate per app, numbered with a balloon, the hatching says which category
// the app is in; the parts list beside it is the accessible reading of the same numbers. Nothing here is sized by invented data.

const GAP = 78
const HATCH_N = 5

export default function Assembly({ apps, categories }: { apps: HomeProject[]; categories: string[] }) {
  const [hot, setHot] = useState<number | null>(null)
  const n = apps.length
  const top = 18
  const h = top + 56 + (n - 1) * GAP + 54
  const kind = (app: HomeProject) => Math.max(0, categories.indexOf(app.category || app.categoryName || '')) % HATCH_N
  return (
    <div className="bp-assembly" data-hot={hot ?? undefined}>
      <svg viewBox={`0 0 520 ${h}`} aria-hidden="true" focusable="false" data-draw="">
        <defs>
          {Array.from({ length: HATCH_N }, (_, k) => (
            <pattern key={k} id={`bp-h${k}`} width={[7, 11, 7, 14, 9][k]} height={[7, 11, 7, 14, 9][k]} patternUnits="userSpaceOnUse" patternTransform={`rotate(${[45, -45, 0, 90, 20][k]})`}>
              <line x1="0" y1="0" x2="0" y2={[7, 11, 7, 14, 9][k]} />
            </pattern>
          ))}
        </defs>
        <path className="bp-d bp-axis" pathLength={1} d={`M200 ${top - 6}V${h - 14}`} />
        {apps.map((app, i) => {
          const y = top + 34 + i * GAP
          return (
            <g key={app.id} className="bp-plate" data-on={hot === i ? '' : undefined} style={{ '--i': i } as CSSProperties}>
              <path className="bp-plate__side bp-d" pathLength={1} d={`M100 ${y}V${y + 12}L200 ${y + 42}L300 ${y + 12}V${y}`} />
              <path className="bp-plate__top bp-d" pathLength={1} d={`M100 ${y}L200 ${y - 30}L300 ${y}L200 ${y + 30}Z`} />
              <path className="bp-plate__hatch" d={`M100 ${y}L200 ${y - 30}L300 ${y}L200 ${y + 30}Z`} fill={`url(#bp-h${kind(app)})`} />
              <path className="bp-lead bp-d" pathLength={1} d={`M300 ${y}H388`} />
              <circle className="bp-balloon bp-d" pathLength={1} cx="404" cy={y} r="15" />
              <text x="404" y={y + 5} textAnchor="middle">{i + 1}</text>
            </g>
          )
        })}
      </svg>
      <ol className="bp-parts" aria-label="부원 앱 부품 목록">
        {apps.map((app, i) => {
          const href = safeProjectLinkUrl(app.linkUrl)
          return (
            <li key={app.id} onPointerEnter={() => setHot(i)} onPointerLeave={() => setHot(null)} onFocus={() => setHot(i)} onBlur={() => setHot(null)} data-on={hot === i ? '' : undefined} style={{ '--i': i } as CSSProperties}>
              <span className="bp-parts__n" aria-hidden="true">{i + 1}</span>
              <div>
                <h3><Link to={`/apps/${app.id}`}>{app.title}</Link></h3>
                <p className="bp-parts__meta">{[app.categoryName || app.category, app.madeBy].filter(Boolean).join(' · ')}</p>
                {app.description && <p className="bp-parts__desc">{app.description}</p>}
                {href && <a className="bp-parts__link" href={href} target="_blank" rel="noreferrer noopener">{projectAddressLabel(app.linkUrl, app.displayUrl)}<ArrowUpRight size={13} aria-hidden="true" /></a>}
              </div>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
