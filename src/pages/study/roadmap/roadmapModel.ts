// Pure model of the roadmap map: course data, layout and edge paths. No React, so unit tests can run it under node.
import { STUDIES } from '../studies'
import { studyOutline } from '../studyOutline'
import { ROADMAP_EDGES, ROADMAP_FIRST_TRACK_ANGLE, ROADMAP_TRACKS } from './roadmapData'

export interface RoadmapCourse {
  id: string
  title: string
  subtitle: string
  description: string
  trackId: string
  chapters: { id: string; title: string }[]
}
export interface RoadmapPos { x: number; y: number; ang: number; r: number }
export interface RoadmapEdge { key: string; from: string; to: string; kind: 'hub' | 'root' | 'course'; cross: boolean; track: string; d: string }

export const NODE_W = 196
export const NODE_H = 54
export const TRACK_W = 196
export const TRACK_H = 56
export const CENTER_R = 66
export const ROADMAP_X_SCALE = 1.6
const RY = 1
const R_TRACK = 260
const R0 = 430
const RSTEP = 148
const STAGGER = 96
const radius = (depth: number) => (depth <= 2 ? R0 + (depth - 1) * RSTEP : R0 + RSTEP + (depth - 2) * 80)

// Stagger crowded branches and tuck the outer tips into the first view.
const NODE_OFFSETS: Record<string, [radius: number, degrees: number]> = {
  c: [-95, 4],
  'c-intermediate': [-125, 0],
  cpp: [-75, 0],
  'cpp-modern': [-87, 0],
  'linux-systems': [100, 56],
  'crypto-math': [0, 3],
  network: [45, 4],
  security: [-25, 0],
  'web-hacking': [0, 7],
  pwnable: [0, 10],
  app: [0, -2],
  sql: [-20, 0],
  'sql-intermediate': [-170, 4],
  'algo-math': [-73, -3],
  'algo-advanced': [-30, -2],
  'track:algorithm': [0, -5],
  'track:ai': [60, -11],
  prompt: [-30, -1],
  git: [-90, -3],
  'cs-basics': [15, 3],
  'web-intermediate': [-35, -1],
  'web-advanced': [-25, 2],
  'python-advanced': [50, 2],
  'java-intermediate': [-100, 10],
  'git-intermediate': [-120, -7],
}

/** Radii of the faint guide rings behind the map: the track ring, then one per depth. */
export const GUIDE_RADII = [R_TRACK, radius(1), radius(2), radius(3), radius(4)]
export const tracks = ROADMAP_TRACKS
export const edgeList = ROADMAP_EDGES
export const courses: Record<string, RoadmapCourse> = {}
export const trackOf: Record<string, string> = {}
for (const track of tracks) for (const id of track.courses) trackOf[id] = track.id
for (const study of STUDIES) {
  courses[study.id] = { id: study.id, title: study.title, subtitle: study.subtitle, description: study.description, trackId: trackOf[study.id], chapters: studyOutline[study.id] ?? [] }
}
export const courseIds = tracks.flatMap((track) => track.courses)
export const parentsOf = (id: string) => edgeList.filter((edge) => edge[1] === id).map((edge) => edge[0])
export const childrenOf = (id: string) => edgeList.filter((edge) => edge[0] === id).map((edge) => edge[1])
const inTrackParents = (id: string) => parentsOf(id).filter((p) => trackOf[p] === trackOf[id])

export const pos: Record<string, RoadmapPos> = {}
export const depthOf: Record<string, number> = {}

function layout() {
  const kids: Record<string, string[]> = {}
  const roots: Record<string, string[]> = {}
  for (const track of tracks) {
    roots[track.id] = track.courses.filter((id) => !inTrackParents(id).length)
    for (const id of track.courses) kids[id] = track.courses.filter((k) => inTrackParents(k)[0] === id)
    const depth = (id: string): number => (depthOf[id] ||= 1 + Math.max(0, ...inTrackParents(id).map(depth)))
    track.courses.forEach(depth)
  }
  // A course with one follower is a staircase step: it takes a little more angle so the chain does not stack.
  const leaves = (id: string): number => (kids[id].length === 1 ? leaves(kids[id][0]) + 0.8 : kids[id].length ? kids[id].reduce((sum, k) => sum + leaves(k), 0) : 1)
  const weight = (trackId: string) => (trackId === 'dev' ? 0.5 : trackId === 'security' ? 0.5 : 0.3) + Math.max(2.0, roots[trackId].reduce((sum, id) => sum + leaves(id), 0))
  const unit = 360 / tracks.reduce((sum, track) => sum + weight(track.id), 0)
  const polar = (r: number, deg: number): [number, number] => [Math.cos((deg * Math.PI) / 180) * r * ROADMAP_X_SCALE, Math.sin((deg * Math.PI) / 180) * r * RY]
  let angle = ROADMAP_FIRST_TRACK_ANGLE - (weight(tracks[0].id) * unit) / 2
  for (const track of tracks) {
    const a0 = angle
    const a1 = angle + weight(track.id) * unit
    angle = a1
    const mid = (a0 + a1) / 2
    const [tx, ty] = polar(R_TRACK, mid)
    pos[`track:${track.id}`] = { x: tx, y: ty, ang: mid, r: R_TRACK }
    let cur = mid - (roots[track.id].reduce((sum, id) => sum + leaves(id), 0) * unit) / 2
    let leafRoot = 0
    const place = (id: string) => {
      // Many bare roots side by side would touch near the top and bottom of the ellipse, so every other one steps one ring out.
      const stagger = !kids[id].length && depthOf[id] === 1 && roots[track.id].length > 2 ? (leafRoot++ % 2) * STAGGER : 0
      const r = radius(depthOf[id]) + stagger
      if (kids[id].length === 1) {
        const m = cur + unit * 0.4
        const [x, y] = polar(r, m)
        pos[id] = { x, y, ang: m, r }
        cur += unit * 0.8
        place(kids[id][0])
        return
      }
      const span = leaves(id) * unit
      const m = cur + span / 2
      const [x, y] = polar(r, m)
      pos[id] = { x, y, ang: m, r }
      if (kids[id].length) {
        const save = cur
        kids[id].forEach(place)
        cur = save + span
        const m2 = (pos[kids[id][0]].ang + pos[kids[id][kids[id].length - 1]].ang) / 2
        const [x2, y2] = polar(r, m2)
        Object.assign(pos[id], { x: x2, y: y2, ang: m2 })
      } else cur += span
    }
    roots[track.id].forEach(place)
  }
  for (const [id, [radialOffset, angularOffset]] of Object.entries(NODE_OFFSETS)) {
    const node = pos[id]
    if (!node) continue
    const r = node.r + radialOffset
    const ang = node.ang + angularOffset
    const [x, y] = polar(r, ang)
    pos[id] = { x, y, ang, r }
  }
  pos.center = { x: 0, y: 0, ang: 0, r: 0 }
  return polar
}
const polar = layout()

export const allKeys = ['center', ...tracks.map((track) => `track:${track.id}`), ...courseIds]
export const sizeOf = (key: string) => (key === 'center' ? { w: CENTER_R * 2, h: CENTER_R * 2 } : key.startsWith('track:') ? { w: TRACK_W, h: TRACK_H } : { w: NODE_W, h: NODE_H })
const inside = (p: [number, number], key: string, pad: number) => {
  const s = sizeOf(key)
  const q = pos[key]
  return key === 'center' ? Math.hypot(p[0] - q.x, p[1] - q.y) < CENTER_R + pad : Math.abs(p[0] - q.x) < s.w / 2 + pad && Math.abs(p[1] - q.y) < s.h / 2 + pad
}
const SAMPLES = 48
const quad = (A: [number, number], C: [number, number], B: [number, number]) => {
  const pts: [number, number][] = []
  for (let i = 0; i <= SAMPLES; i++) {
    const t = i / SAMPLES
    const u = 1 - t
    pts.push([u * u * A[0] + 2 * u * t * C[0] + t * t * B[0], u * u * A[1] + 2 * u * t * C[1] + t * t * B[1]])
  }
  return pts
}
/** The part of a sampled curve between the two boxes: cut where it leaves a's box and enters b's, so arrowheads sit on the borders. */
function trim(pts: [number, number][], a: string, b: string) {
  let i = 0
  while (i < pts.length - 1 && inside(pts[i], a, 4)) i++
  let j = pts.length - 1
  while (j > i && inside(pts[j], b, 8)) j--
  return pts.slice(i, j + 1)
}
/** How many other nodes (with a little air around them) the visible part of a curve runs through. Used by the router and by the unit test. */
export function crossings(a: string, b: string, d: string) {
  const pts = (d.slice(1).split('L')).map((p) => p.split(' ').map(Number) as [number, number])
  return allKeys.filter((key) => key !== a && key !== b && pts.some((p) => inside(p, key, 6)))
}
/** A curve from node a to node b. The default bend is tried first, then other bends (outward, inward, sideways); the first one that touches no other node wins. */
function curve(a: string, b: string, cross: boolean) {
  const A: [number, number] = [pos[a].x, pos[a].y]
  const B: [number, number] = [pos[b].x, pos[b].y]
  const M: [number, number] = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2]
  const candidates: [number, number][] = []
  if (cross) candidates.push([M[0] * 1.3, M[1] * 1.3])
  else if (a === 'center') candidates.push(M)
  else { const r = pos[a].r + (pos[b].r - pos[a].r) * 0.5; candidates.push(polar(r, pos[b].ang)) }
  const nx = -(B[1] - A[1])
  const ny = B[0] - A[0]
  const len = Math.hypot(nx, ny) || 1
  for (const k of [1.6, 2, 0.8, 0.45]) candidates.push([M[0] * k, M[1] * k])
  for (const off of [10, 20, 30, 40, 50, 60, 70, 85, 100, 120, 140, 180, 220, 270, 320, 400, 500, 700]) for (const sign of [1, -1]) candidates.push([M[0] + (sign * nx * off) / len, M[1] + (sign * ny * off) / len])
  // A curve that swings out past the outermost nodes is cut off by the stage in the first view: among curves that touch no node, the one that overshoots the node box least wins.
  const box = nodeBox(allKeys)
  const overshoot = (pts: [number, number][]) => Math.max(0, ...pts.map(([x, y]) => Math.max(box.x0 - x, x - box.x1, box.y0 - y, y - box.y1)))
  let best: { pts: [number, number][]; hits: number; over: number } | null = null
  for (const C of candidates) {
    const pts = trim(quad(A, C, B), a, b)
    const hits = crossings(a, b, `M${pts.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('L')}`).length
    const over = overshoot(pts)
    if (!best || hits < best.hits || (hits === best.hits && over < best.over)) best = { pts, hits, over }
    if (!hits && !over) break
  }
  // Still swinging out: the straight corridor between the two nodes is full, so look for a bend anywhere inside the node box.
  if (best.over > 0) {
    for (let cx = box.x0; cx <= box.x1; cx += 40) {
      for (let cy = box.y0; cy <= box.y1; cy += 40) {
        const pts = trim(quad(A, [cx, cy], B), a, b)
        const over = overshoot(pts)
        if (over >= best.over && best.hits === 0) continue
        const hits = crossings(a, b, `M${pts.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('L')}`).length
        if (hits < best.hits || (hits === best.hits && over < best.over)) best = { pts, hits, over }
      }
    }
  }
  return `M${best!.pts.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('L')}`
}

export const edges: RoadmapEdge[] = [
  ...tracks.map((track): RoadmapEdge => ({ key: `hub:${track.id}`, from: 'center', to: `track:${track.id}`, kind: 'hub', cross: false, track: track.id, d: curve('center', `track:${track.id}`, false) })),
  ...tracks.flatMap((track) => track.courses.filter((id) => !inTrackParents(id).length).map((id): RoadmapEdge => ({ key: `root:${id}`, from: `track:${track.id}`, to: id, kind: 'root', cross: false, track: track.id, d: curve(`track:${track.id}`, id, false) }))),
  ...edgeList.map(([from, to]): RoadmapEdge => ({ key: `${from}>${to}`, from, to, kind: 'course', cross: trackOf[from] !== trackOf[to], track: trackOf[to], d: curve(from, to, trackOf[from] !== trackOf[to]) })),
]

/** The box around the given nodes alone. */
function nodeBox(keys: string[]) {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const key of keys) {
    const s = sizeOf(key)
    const p = pos[key]
    x0 = Math.min(x0, p.x - s.w / 2)
    x1 = Math.max(x1, p.x + s.w / 2)
    y0 = Math.min(y0, p.y - s.h / 2)
    y1 = Math.max(y1, p.y + s.h / 2)
  }
  return { x0, y0, x1, y1 }
}
/** The box around the given nodes. With `withEdges` it also holds the curves that join them: for a fitted view, where a curve outside the box would be clipped. */
export function bounds(keys: string[], withEdges = false) {
  let { x0, y0, x1, y1 } = nodeBox(keys)
  // Edges bend outside the nodes they join (the router swings them around other nodes): a fitted view must hold the whole curve, or the stage clips it. The first view stays centred on the nodes alone.
  const set = new Set(withEdges ? keys : [])
  for (const edge of edges) {
    if (!set.has(edge.from) || !set.has(edge.to)) continue
    for (const part of edge.d.slice(1).split('L')) {
      const [px, py] = part.split(' ').map(Number)
      x0 = Math.min(x0, px)
      x1 = Math.max(x1, px)
      y0 = Math.min(y0, py)
      y1 = Math.max(y1, py)
    }
  }
  return { x0, y0, x1, y1 }
}

/** What the page knows about the member's progress: not signed in, still loading, failed to load, or loaded. */
export type RoadmapStatus = 'guest' | 'loading' | 'error' | 'ready'
/** Member progress: chapter ids done per course, or null when nothing is known (guest, loading, failed). Then nothing is marked as done or recommended. */
export type RoadmapProgress = Record<string, string[]> | null
/** Turns the progress API reply into RoadmapProgress. Anything that is not a list of {courseId, chapters[]} rows is rejected (null), unknown courses and non-string ids are dropped. */
export function sanitizeProgress(rows: unknown): RoadmapProgress {
  if (!Array.isArray(rows)) return null
  const out: Record<string, string[]> = {}
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue
    const { courseId, chapters } = row as { courseId?: unknown; chapters?: unknown }
    if (typeof courseId !== 'string' || !courses[courseId] || !Array.isArray(chapters)) continue
    out[courseId] = [...new Set(chapters.filter((c): c is string => typeof c === 'string'))]
  }
  return out
}
/** Chapters of `id` that are in the outline and done. Retired or repeated ids in the reply are not counted. */
export const doneCount = (progress: RoadmapProgress, id: string) => (progress ? courses[id].chapters.filter((chapter) => progress[id]?.includes(chapter.id)).length : 0)
export const totalOf = (id: string) => courses[id].chapters.length
const percent = (done: number, total: number) => (total ? (done >= total ? 100 : Math.min(99, Math.round((done / total) * 100))) : 0)
export const percentOf = (progress: RoadmapProgress, id: string) => percent(doneCount(progress, id), totalOf(id))
export const isStarted = (progress: RoadmapProgress, id: string) => doneCount(progress, id) > 0
export const isFinished = (progress: RoadmapProgress, id: string) => totalOf(id) > 0 && doneCount(progress, id) >= totalOf(id)
export const overallCounts = (progress: RoadmapProgress) => ({ done: courseIds.reduce((sum, id) => sum + doneCount(progress, id), 0), total: courseIds.reduce((sum, id) => sum + totalOf(id), 0) })
export function overallPercent(progress: RoadmapProgress) {
  const { done, total } = overallCounts(progress)
  return percent(done, total)
}
/** "Next up": not started, has prerequisites, and every prerequisite is finished (by chapter count, not by rounded percent). Never without progress. */
export function isNextUp(progress: RoadmapProgress, id: string) {
  const before = parentsOf(id)
  return Boolean(progress) && !isStarted(progress, id) && before.length > 0 && before.every((p) => isFinished(progress, p))
}
/** A line is "walked" when its source course is finished and its target course is started. */
export const isWalked = (progress: RoadmapProgress, from: string, to: string) => isFinished(progress, from) && isStarted(progress, to)
/** The reason an order edge exists, or undefined. */
export const reasonOf = (from: string, to: string) => edgeList.find((edge) => edge[0] === from && edge[1] === to)?.[2]
/** First chapter of `id` that is not done yet, or undefined once the course is finished. */
export const firstOpenChapter = (progress: RoadmapProgress, id: string) => courses[id].chapters.find((chapter) => !progress?.[id]?.includes(chapter.id))
/** Every course on a path through `id`: all it needs and all it opens. */
export function chainOf(id: string) {
  const seen = new Set([id])
  const walk = (next: (course: string) => string[], from: string) => next(from).forEach((c) => { if (!seen.has(c)) { seen.add(c); walk(next, c) } })
  walk(parentsOf, id)
  walk(childrenOf, id)
  return seen
}
