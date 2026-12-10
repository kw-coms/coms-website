import { useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'
import { projectAddressLabel, safeProjectLinkUrl } from '../../../../utils/appProjectUrls'
import type { HomeProject } from '../../kit/useHomeData'

// Sheet A-03: the member apps as an exploded assembly grouped by kind. Each stack is one kind and each plate in it is one real app,
// so the drawing is a count; the hatching names the kind. The parts list beside it is the accessible reading. Nothing here is invented.

const HATCH_N = 5

type Kind = { key: string; name: string; count: number }

export default function Assembly({ apps, kinds }: { apps: HomeProject[]; kinds: Kind[] }) {
  const [hot, setHot] = useState<number | null>(null)
  // One stack per kind of app (web, game, app): a plate is one real app, so the height of the stack is the count.
  // Hatching names the kind; the apps listed beside it light up their own stack.
  const shown = kinds.slice(0, 3)
  const STEP = 22
  const PW = 70
  const PH = 24
  const cap = 12
  const tallest = Math.min(cap, Math.max(1, ...shown.map((k) => k.count)))
  const h = 70 + tallest * STEP + 90
  const colW = 520 / Math.max(1, shown.length)
  const stackOf = (app: HomeProject) => shown.findIndex((k) => k.key === (app.category || app.categoryName || ''))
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
        {shown.map((k, c) => {
          const cx = colW * c + colW / 2
          const n = Math.min(cap, k.count)
          const base = 40 + tallest * STEP
          const on = hot !== null && stackOf(apps[hot]) === c
          return (
            <g key={k.key} className="bp-plate" data-on={on ? '' : undefined} style={{ '--i': c } as CSSProperties}>
              <path className="bp-axis bp-d" pathLength={1} d={`M${cx} ${base - n * STEP - 22}V${base + 34}`} />
              {Array.from({ length: n }, (_, p) => {
                const y = base - p * STEP
                return (
                  <g key={p}>
                    <path className="bp-plate__side bp-d" pathLength={1} d={`M${cx - PW} ${y}V${y + 6}L${cx} ${y + PH + 6}L${cx + PW} ${y + 6}V${y}`} />
                    <path className="bp-plate__top bp-d" pathLength={1} d={`M${cx - PW} ${y}L${cx} ${y - PH}L${cx + PW} ${y}L${cx} ${y + PH}Z`} />
                    <path className="bp-plate__hatch" d={`M${cx - PW} ${y}L${cx} ${y - PH}L${cx + PW} ${y}L${cx} ${y + PH}Z`} fill={`url(#bp-h${c % HATCH_N})`} />
                  </g>
                )
              })}
              <text x={cx} y={base + 62} textAnchor="middle">{k.name}</text>
              <text x={cx} y={base + 82} textAnchor="middle" className="bp-assembly__n">{k.count}개{k.count > cap ? ` · 위 ${cap}장만 그림` : ''}</text>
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
