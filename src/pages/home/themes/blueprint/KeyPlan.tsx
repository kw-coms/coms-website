import { NOMINAL, regionsFor } from './layout'

// A small key plan: the master sheet in outline with one region filled, so a single sheet shows where it sits on the whole.
export default function KeyPlan({ active, notes = false }: { active: string; notes?: boolean }) {
  const { W, H, rects } = NOMINAL
  return (
    <svg className="bp-keyplan" viewBox={`0 0 ${W} ${H}`} aria-hidden="true" focusable="false">
      <rect className="bp-keyplan__sheet" x="0" y="0" width={W} height={H} />
      {regionsFor(notes).map((r, k) => <rect key={r.id} className={r.id === active ? 'bp-keyplan__on' : undefined} x={rects[k].x} y={rects[k].y} width={rects[k].w} height={rects[k].h} />)}
    </svg>
  )
}
