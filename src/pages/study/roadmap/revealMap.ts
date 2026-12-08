import { edges } from './roadmapModel'

const KEY = 'coms.studymap.revealed:v1'
const TOTAL = 1600
const EDGE_MS = 260
const NODE_MS = 180
const EASE = 'cubic-bezier(.2, .7, .2, 1)'

export const alreadyRevealed = () => { try { return sessionStorage.getItem(KEY) === '1' } catch { return false } }
const markRevealed = () => { try { sessionStorage.setItem(KEY, '1') } catch { /* storage blocked: the reveal may replay, which is harmless */ } }

/** Keeps the map hidden (visually only) until playReveal runs. */
export const PRE = 'rm-pre'

/**
 * Unfolds the map outward from the centre: each edge draws parent to child, then the child fades in.
 * Only opacity, transform and stroke-dashoffset are animated (WAAPI), so nothing is ever inert or removed from the tree.
 * Returns a function that ends the reveal at once and shows the finished map.
 */
export function playReveal(vp: SVGGElement): () => void {
  markRevealed()
  const anims: Animation[] = []
  const arrowed: SVGPathElement[] = []
  let ended = false
  const done = () => {
    if (ended) return
    ended = true
    anims.forEach((a) => a.cancel())
    arrowed.forEach((p) => { p.style.markerEnd = '' })
    vp.classList.remove(PRE)
  }
  const nodeEl = new Map<string, SVGGElement>()
  vp.querySelectorAll<SVGGElement>('[data-rm-key]').forEach((n) => nodeEl.set(n.dataset.rmKey!, n))
  const edgeEl = new Map<string, SVGPathElement>()
  vp.querySelectorAll<SVGPathElement>('[data-edge]').forEach((p) => edgeEl.set(p.dataset.edge!, p))

  // BFS ring of every node over the same-field tree edges; cross-field edges only add links, so they draw last.
  const tree = edges.filter((e) => !e.cross)
  const ring: Record<string, number> = { center: 0 }
  for (let changed = true; changed;) {
    changed = false
    for (const e of tree) if (e.from in ring && !(e.to in ring)) { ring[e.to] = ring[e.from] + 1; changed = true }
  }
  const appearAt: Record<string, number> = { center: 0 }
  type Job = { run: (delay: number, scale: number) => Animation; delay: number; end: number }
  const jobs: Job[] = []
  const fadeNode = (key: string, delay: number, ms: number): Job | null => {
    const el = nodeEl.get(key)
    if (!el) return null
    const m = (el.getAttribute('transform') ?? '').match(/translate\((-?[\d.]+)[ ,]+(-?[\d.]+)\)/)
    const at = `translate(${m ? m[1] : 0}px, ${m ? m[2] : 0}px)`
    return { delay, end: delay + ms, run: (d, s) => el.animate([{ opacity: 0, transform: `${at} scale(.85)` }, { opacity: 1, transform: `${at} scale(1)` }], { delay: d, duration: ms * s, easing: EASE, fill: 'backwards' }) }
  }
  const centre = fadeNode('center', 0, NODE_MS)
  if (centre) jobs.push(centre)
  vp.querySelectorAll<SVGElement>('.rm-guide').forEach((g) => jobs.push({ delay: 0, end: 400, run: (d, s) => g.animate([{ opacity: 0 }, { opacity: 1 }], { delay: d, duration: 400 * s, easing: EASE, fill: 'backwards' }) }))

  const drawEdge = (key: string, delay: number): Job | null => {
    const p = edgeEl.get(key)
    if (!p) return null
    const len = p.getTotalLength()
    arrowed.push(p)
    p.style.markerEnd = 'none'
    return { delay, end: delay + EDGE_MS, run: (d, s) => {
      const a = p.animate([{ strokeDasharray: `${len} ${len}`, strokeDashoffset: len, opacity: 0 }, { strokeDasharray: `${len} ${len}`, strokeDashoffset: 0, opacity: 1 }], { delay: d, duration: EDGE_MS * s, easing: EASE, fill: 'backwards' })
      void a.finished.then(() => { p.style.markerEnd = '' }, () => {})
      return a
    } }
  }

  const byRing = new Map<number, typeof tree>()
  tree.forEach((e) => { const r = ring[e.to]; if (r) byRing.set(r, [...(byRing.get(r) ?? []), e]) })
  let treeEnd = 0
  for (const r of [...byRing.keys()].sort((a, b) => a - b)) {
    const list = byRing.get(r)!
    const stagger = Math.min(40, 200 / Math.max(1, list.length - 1))
    list.forEach((e, i) => {
      // A ring starts while the previous one is mostly drawn, but never before its own parent has appeared.
      const start = Math.max(140 + (r - 1) * 150 + i * stagger, (appearAt[e.from] ?? 0) - NODE_MS * 0.4)
      const edgeJob = drawEdge(e.key, start)
      if (edgeJob) jobs.push(edgeJob)
      const nodeJob = fadeNode(e.to, start + EDGE_MS - 60, NODE_MS)
      if (nodeJob) { jobs.push(nodeJob); appearAt[e.to] = nodeJob.delay }
      treeEnd = Math.max(treeEnd, start + EDGE_MS - 60 + NODE_MS)
    })
  }
  const cross = edges.filter((e) => e.cross)
  cross.forEach((e, i) => { const job = drawEdge(e.key, treeEnd - 120 + i * Math.min(30, 160 / Math.max(1, cross.length - 1))); if (job) jobs.push(job) })

  const end = Math.max(...jobs.map((j) => j.end))
  const scale = end > TOTAL ? TOTAL / end : 1
  vp.classList.add(PRE)
  for (const j of jobs) anims.push(j.run(j.delay * scale, scale))
  vp.classList.remove(PRE) // the animations hold the hidden start state until each one begins
  void Promise.allSettled(anims.map((a) => a.finished)).then(done)
  return done
}
